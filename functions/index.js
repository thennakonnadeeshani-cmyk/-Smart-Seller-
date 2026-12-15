const {setGlobalOptions} = require("firebase-functions/v2");
const {onCall, HttpsError} = require("firebase-functions/v2/https");
const {onRequest} = require("firebase-functions/v2/https");
const {defineSecret, defineString} = require("firebase-functions/params");
const admin = require("firebase-admin");

admin.initializeApp();
setGlobalOptions({region: "us-central1"});

const stripeSecretKey = defineSecret("STRIPE_SECRET_KEY");
const stripeWebhookSecret = defineSecret("STRIPE_WEBHOOK_SECRET");
const appBaseUrl = defineString("APP_BASE_URL", {
  default: "https://smart-seller-401dc.web.app",
});
const SELLER_AGREEMENT_VERSION = "2026-12-15-v1";

async function stripeRequest(secret, path, form) {
  const response = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${secret}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(form).toString(),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error?.message || "Stripe request failed");
  return result;
}

exports.createStripeCheckout = onCall(
  {secrets: [stripeSecretKey]},
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Sign in required");
    const listingId = String(request.data?.listingId || "");
    if (!listingId) throw new HttpsError("invalid-argument", "Listing ID is required");

    const db = admin.firestore();
    const listingRef = db.collection("listings").doc(listingId);
    const listing = await listingRef.get();
    if (!listing.exists) throw new HttpsError("not-found", "Listing not found");
    const data = listing.data();
    if (data.sellerUid !== request.auth.uid) {
      throw new HttpsError("permission-denied", "Not your listing");
    }
    if (data.status !== "pending" || data.paymentStatus !== "not_paid") {
      throw new HttpsError("failed-precondition", "Listing is not awaiting payment");
    }
    if (data.sellerAgreementAccepted !== true ||
        data.sellerAgreementVersion !== SELLER_AGREEMENT_VERSION ||
        !data.sellerAgreementAcceptedAt) {
      throw new HttpsError(
        "failed-precondition",
        "Seller Agreement acceptance is required"
      );
    }
    const currency = String(data.currency || "").toLowerCase();
    if (!["usd", "lkr"].includes(currency)) {
      throw new HttpsError("failed-precondition", "Unsupported currency");
    }

    const amount = Math.round(Number(data.price) * 100);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new HttpsError("invalid-argument", "Invalid listing price");
    }

    const baseUrl = appBaseUrl.value().replace(/\/$/, "");
    const session = await stripeRequest(stripeSecretKey.value(), "checkout/sessions", {
      mode: "payment",
      "line_items[0][price_data][currency]": currency,
      "line_items[0][price_data][product_data][name]": data.title,
      "line_items[0][price_data][unit_amount]": String(amount),
      "line_items[0][quantity]": "1",
      "success_url": `${baseUrl}/?payment=success&listing=${encodeURIComponent(listingId)}`,
      "cancel_url": `${baseUrl}/?payment=cancelled&listing=${encodeURIComponent(listingId)}`,
      "metadata[listingId]": listingId,
      "metadata[sellerUid]": request.auth.uid,
    });

    await listingRef.update({
      paymentStatus: "pending",
      paymentProvider: "stripe",
      paymentReference: session.id,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });
    return {url: session.url};
  }
);

exports.stripeWebhook = onRequest(
  {secrets: [stripeWebhookSecret]},
  async (request, response) => {
    const signature = request.headers["stripe-signature"];
    const crypto = require("crypto");
    const secret = stripeWebhookSecret.value();
    const rawBody = request.rawBody;
    if (!signature || !rawBody) {
      response.status(400).send("Missing signature or body");
      return;
    }

    const parts = String(signature).split(",");
    const timestamp = parts.find((part) => part.startsWith("t="))?.slice(2);
    const expected = parts.find((part) => part.startsWith("v1="))?.slice(3);
    if (!timestamp || !expected) {
      response.status(400).send("Invalid Stripe signature");
      return;
    }
    if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) {
      response.status(400).send("Expired Stripe signature");
      return;
    }
    const digest = crypto.createHmac("sha256", secret)
      .update(`${timestamp}.${rawBody.toString("utf8")}`, "utf8")
      .digest("hex");
    const digestBuffer = Buffer.from(digest, "hex");
    const expectedBuffer = Buffer.from(expected, "hex");
    if (digestBuffer.length !== expectedBuffer.length ||
        !crypto.timingSafeEqual(digestBuffer, expectedBuffer)) {
      response.status(400).send("Invalid Stripe signature");
      return;
    }

    let event;
    try {
      event = JSON.parse(rawBody.toString("utf8"));
    } catch (_error) {
      response.status(400).send("Invalid event");
      return;
    }
    if (event.type === "checkout.session.completed") {
      const session = event.data.object;
      if (session.payment_status !== "paid") {
        response.status(200).send("Not paid");
        return;
      }
      const listingId = session.metadata?.listingId;
      if (!listingId) {
        response.status(400).send("Missing listing metadata");
        return;
      }
      const listingRef = admin.firestore().collection("listings").doc(listingId);
      const listing = await listingRef.get();
      if (!listing.exists) {
        response.status(400).send("Listing not found");
        return;
      }
      const listingData = listing.data();
      if (listingData.sellerAgreementAccepted !== true ||
          listingData.sellerAgreementVersion !== SELLER_AGREEMENT_VERSION ||
          !listingData.sellerAgreementAcceptedAt) {
        response.status(400).send("Seller Agreement acceptance is missing");
        return;
      }
      const expectedAmount = Math.round(Number(listingData.price) * 100);
      if (session.metadata?.sellerUid !== listingData.sellerUid ||
          session.amount_total !== expectedAmount ||
          session.currency !== String(listingData.currency || "").toLowerCase()) {
        response.status(400).send("Payment does not match listing");
        return;
      }
      await listingRef.update({
        paymentStatus: "paid",
        paymentVerifiedAt: admin.firestore.FieldValue.serverTimestamp(),
        paymentReference: session.id,
        paymentProvider: "stripe",
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    }
    response.status(200).send("ok");
  }
);
