# Firebase web app configuration

Terraform imports the existing Firebase web app, reads its client configuration,
and writes `firebase-applet-config.json` for the local app. The generated file
is ignored by Git; do not commit it.

## Setup

1. Install Terraform 1.5 or later and the Google Cloud CLI.
2. Copy `terraform.tfvars.example` to `terraform.tfvars`. Confirm the project
   and app IDs, then replace `firebase_web_app_display_name` with the exact
   display name shown for the existing app in Firebase Console.
3. Authenticate Terraform with Application Default Credentials:

   ```sh
   gcloud auth application-default login
   ```

4. Initialize and review the plan:

   ```sh
   terraform init
   terraform plan
   ```

   The plan should import the existing app and create the ignored local config
   file. If it proposes creating a new app or changing the existing app, stop
   and correct the IDs or display name before applying.

5. Apply the reviewed plan:

   ```sh
   terraform apply
   ```

The generated config is consumed by `src/lib/firebase.ts` and
`src/lib/firebase-admin.ts`. Re-run `terraform apply` after changing the
Firebase app configuration.

For Firebase App Hosting, configure the `VITE_FIREBASE_*` values from the
generated config as build-time environment variables. Set `FIREBASE_PROJECT_ID`
for the server-side Firebase Admin SDK at runtime. The client API key is
intentionally included in the browser bundle; it is not a private credential.

Do not commit `terraform.tfvars`, Terraform state, or
`firebase-applet-config.json`. The Firebase web API key is client configuration,
not a service-account credential; Firebase authorization must still be enforced
with appropriate Authentication and Security Rules.
