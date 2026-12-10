#!/usr/bin/env bash
# One-time setup of the Zeus Group website publish job (docs/WEBSITE_CMS.md).
# Safe to re-run. Needs `gcloud auth login` as an owner of the project, and the
# website repository to exist: set WEBSITE_REPO_OWNER / WEBSITE_REPO_NAME below
# (or in the environment) first. The first run stops at a link to authorise
# GitHub: open it, approve, then run this again.
#
# Until this has run, "Publish now" in ZeusOS records that no build started;
# nothing else in the CMS depends on it.
set -euo pipefail
PROJECT=zeusos
REGION=europe-west1
SA=zeus-website-publisher
SA_EMAIL="$SA@$PROJECT.iam.gserviceaccount.com"
SITE=zeus-group-website
REPO_OWNER="${WEBSITE_REPO_OWNER:?set WEBSITE_REPO_OWNER to the GitHub owner of the website repository}"
REPO_NAME="${WEBSITE_REPO_NAME:?set WEBSITE_REPO_NAME to the website repository name}"
REPO_ID="$REPO_OWNER-$REPO_NAME"
REPO="projects/$PROJECT/locations/$REGION/connections/github/repositories/$REPO_ID"
RUNTIME_SA="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')-compute@developer.gserviceaccount.com"

gcloud services enable cloudbuild.googleapis.com secretmanager.googleapis.com pubsub.googleapis.com --project "$PROJECT"

# Cloud Build's own agent stores the GitHub connection's token in Secret Manager.
AGENT="service-$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')@gcp-sa-cloudbuild.iam.gserviceaccount.com"
gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:$AGENT" --role roles/secretmanager.admin --condition=None --quiet >/dev/null

if ! gcloud builds connections describe github --region "$REGION" --project "$PROJECT" >/dev/null 2>&1; then
  sleep 45 # a new grant takes a moment to apply
  gcloud builds connections create github github --region "$REGION" --project "$PROJECT"
fi
STAGE="$(gcloud builds connections describe github --region "$REGION" --project "$PROJECT" --format='value(installationState.stage)')"
if [ "$STAGE" != "COMPLETE" ]; then
  echo "Authorise GitHub at this link, choose $REPO_OWNER and allow $REPO_NAME, then run this script again:"
  gcloud builds connections describe github --region "$REGION" --project "$PROJECT" --format='value(installationState.actionUri)'
  exit 0
fi
gcloud builds repositories describe "$REPO_ID" --connection github --region "$REGION" --project "$PROJECT" >/dev/null 2>&1 ||
  gcloud builds repositories create "$REPO_ID" --connection github --region "$REGION" --project "$PROJECT" \
    --remote-uri "https://github.com/$REPO_OWNER/$REPO_NAME.git"

gcloud iam service-accounts describe "$SA_EMAIL" --project "$PROJECT" >/dev/null 2>&1 ||
  gcloud iam service-accounts create "$SA" --project "$PROJECT" --display-name "Zeus website publisher"

# Reads content and writes build logs. Hosting rights are project-wide in IAM;
# this job's deploy names the one site.
for ROLE in roles/datastore.viewer roles/firebasehosting.admin roles/logging.logWriter roles/firebase.viewer; do
  gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:$SA_EMAIL" --role "$ROLE" --condition=None --quiet >/dev/null
done

# The functions start the trigger and hand it this account.
gcloud projects add-iam-policy-binding "$PROJECT" --member "serviceAccount:$RUNTIME_SA" --role roles/cloudbuild.builds.editor --condition=None --quiet >/dev/null
gcloud iam service-accounts add-iam-policy-binding "$SA_EMAIL" --project "$PROJECT" --member "serviceAccount:$RUNTIME_SA" --role roles/iam.serviceAccountUser --quiet >/dev/null

gcloud pubsub topics describe cloud-builds --project "$PROJECT" >/dev/null 2>&1 ||
  gcloud pubsub topics create cloud-builds --project "$PROJECT"

# The trigger names are the ones functions/src/website/lib/websitePublishPlan.js runs.
if gcloud builds triggers describe zeus-website-publish --region "$REGION" --project "$PROJECT" >/dev/null 2>&1; then
  echo "trigger already exists"
else
  gcloud builds triggers create manual --name zeus-website-publish --region "$REGION" --project "$PROJECT" \
    --repository "$REPO" --branch main --build-config cloudbuild.yaml \
    --service-account "projects/$PROJECT/serviceAccounts/$SA_EMAIL"
fi
if gcloud builds triggers describe zeus-website-preview --region "$REGION" --project "$PROJECT" >/dev/null 2>&1; then
  echo "preview trigger already exists"
else
  gcloud builds triggers create manual --name zeus-website-preview --region "$REGION" --project "$PROJECT" \
    --repository "$REPO" --branch main --build-config cloudbuild.preview.yaml \
    --service-account "projects/$PROJECT/serviceAccounts/$SA_EMAIL"
fi
echo "done: site $SITE publishes through zeus-website-publish as $SA_EMAIL"
