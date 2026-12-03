locals {
  firebase_config = {
    apiKey            = data.google_firebase_web_app_config.default.api_key
    authDomain        = data.google_firebase_web_app_config.default.auth_domain
    projectId         = var.project_id
    databaseURL       = lookup(data.google_firebase_web_app_config.default, "database_url", "")
    storageBucket     = lookup(data.google_firebase_web_app_config.default, "storage_bucket", "")
    messagingSenderId = lookup(data.google_firebase_web_app_config.default, "messaging_sender_id", "")
    measurementId     = lookup(data.google_firebase_web_app_config.default, "measurement_id", "")
    appId             = google_firebase_web_app.default.app_id
  }
}

resource "local_file" "firebase_config" {
  filename        = "${path.module}/firebase-applet-config.json"
  content         = jsonencode(local.firebase_config)
  file_permission = "0600"
}

output "firebase_config" {
  description = "Firebase web app configuration generated for the local application."
  value       = local.firebase_config
}
