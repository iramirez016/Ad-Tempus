resource "google_firebase_web_app" "default" {
  provider        = google-beta
  project         = var.project_id
  display_name    = var.firebase_web_app_display_name
  deletion_policy = "ABANDON"
}

import {
  to = google_firebase_web_app.default
  id = "projects/${var.project_id}/webApps/${var.firebase_web_app_id}"
}
