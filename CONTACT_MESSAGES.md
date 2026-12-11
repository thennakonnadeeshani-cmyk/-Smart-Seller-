# Contact-message inbox setup

The contact form is available at `/contact.html`. Its messages are stored in the Firestore `contactMessages` collection. The administrator inbox is `/admin/messages.html`.

## Deploy and configure

1. In Firebase Console, confirm Email/Password sign-in and Cloud Firestore are enabled for the project configured in `index.html`.
2. Deploy the updated Firestore rules from the repository root:

   ```bash
   firebase deploy --only firestore:rules,hosting
   ```

3. Set the Firebase custom claim `admin: true` for the administrator's existing Auth user UID using a trusted Admin SDK environment. Never put Admin SDK credentials in this repository or browser code. The site's existing admin setup is documented in `README.md`.
4. Open `/contact.html` to submit a test message. Sign into `/admin/messages.html` using the administrator account to review it and save a reply.
5. The reply is saved in Firestore. This static site does not send email automatically; click **Reply by email** to open the admin's mail application and send the saved response. For automated email delivery, add a trusted server/Cloud Function and an email provider.

The admin route is not secret merely because its URL is obscure. Firestore security rules protect message reads and updates, and the admin UI requires the Firebase custom claim. Public users may submit messages but cannot read them or read the replies.

To add a visible navigation link from the existing home page, add an anchor such as `<a href="/contact.html">Contact</a>` to the navigation in `index.html`.
