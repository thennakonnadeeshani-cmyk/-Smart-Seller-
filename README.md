# Smart Seller

A multilingual marketplace frontend using Firebase Authentication, Firestore, and Cloud Storage.

## Firebase setup

1. Create a Firebase project and enable Authentication with Email/Password.
2. Enable Cloud Firestore and Firebase Storage.
3. Deploy rules:

```bash
firebase deploy --only firestore:rules,storage:rules,hosting
```

4. Create the first administrator by setting a custom claim on the user's UID:

```js
admin.auth().setCustomUserClaims(uid, { admin: true });
```

Never grant admin access based on a Firestore field or an email address alone.

## Security

- Public users can read only listings with `status == "live"`.
- Signed-in users can create pending listings owned by their own UID.
- Sellers can edit only their own pending listings and cannot change status, verification, ownership, or payment fields.
- Sellers cannot change or delete listings owned by another seller.
- Storage writes and deletes are restricted to the seller's own `listing-media/{uid}/` path.
- Only users with the Firebase `admin` custom claim can moderate listings.
- Admin clients cannot set `paymentStatus`, `paymentVerifiedAt`, or `paymentReference`; those fields must be written by Firebase Admin SDK code after payment webhook verification.
- A listing cannot be approved for `live` status unless payment fields were server-verified.
- Listing media is limited to 5 MB JPG, PNG, or WebP files.

## API key restrictions

In Google Cloud Console, open the Web API key used by this project:

1. Add only the deployed Hosting origin(s), for example `https://<project>.web.app/*` and `https://<project>.firebaseapp.com/*`.
2. Restrict APIs to Firebase Authentication, Cloud Firestore, Firebase Storage, and any explicitly required Google API.
3. Do not place service-account credentials or payment secrets in this repository or in browser code.
4. Use separate keys for development and production when possible.

## Payment integration

The repository intentionally does **not** claim that listing submission is payment completion. It must be connected to a server-side payment provider before use:

1. Choose Stripe, PayPal, PayHere, or another approved provider.
2. Create a server endpoint or Cloud Function to calculate and create the payment session.
3. Verify the provider's signed webhook before updating a listing's `paymentStatus` and status.
4. Publish a listing only after payment verification and moderator approval.

## Languages

The application explicitly supports the five language sets present in the UI: English, Sinhala, Tamil, Arabic, and Chinese. Additional languages require complete translations and RTL support; they should not be advertised as supported until translated.

## Development

Serve the site locally with:

```bash
firebase emulators:start
```

or:

```bash
python3 -m http.server 8080
```
