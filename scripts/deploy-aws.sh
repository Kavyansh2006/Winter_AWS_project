#!/usr/bin/env bash
set -euo pipefail

PROFILE="${AWS_PROFILE:-fogroute}"
REGION="${AWS_REGION:-ap-south-1}"
STACK_NAME="${STACK_NAME:-fogroute-dev}"
STAGE_NAME="${STAGE_NAME:-dev}"
ALERT_SENDER_MODE="${ALERT_SENDER_MODE:-mock}"

echo "1/6 Checking AWS authentication and Free Plan status..."
aws sts get-caller-identity --profile "$PROFILE" --region "$REGION" >/dev/null
STATUS="$(aws freetier get-account-plan-state --profile "$PROFILE" --region "$REGION" --query accountPlanStatus --output text)"
if [[ "$STATUS" == "NOT_STARTED" ]]; then
  echo "ERROR: AWS project is still NOT_STARTED. Wait for AWS Support activation before deploying." >&2
  exit 1
fi

echo "2/6 Building and verifying artifacts..."
npm run build
npm run verify

echo "3/6 Validating SAM template..."
sam validate --template infra/template.yaml --region "$REGION"

echo "4/6 Deploying stack '$STACK_NAME' in $REGION (AlertSenderMode=$ALERT_SENDER_MODE)..."
sam deploy \
  --template-file infra/template.yaml \
  --stack-name "$STACK_NAME" \
  --region "$REGION" \
  --profile "$PROFILE" \
  --resolve-s3 \
  --capabilities CAPABILITY_IAM \
  --no-fail-on-empty-changeset \
  --parameter-overrides "StageName=$STAGE_NAME DataProvider=demo AlertSenderMode=$ALERT_SENDER_MODE DefaultTransferMinutes=15 StaleAfterSeconds=600"

echo "5/6 Uploading dist/ to private S3 bucket and invalidating CloudFront..."
BUCKET="$(aws cloudformation describe-stacks --stack-name "$STACK_NAME" --region "$REGION" --profile "$PROFILE" --query "Stacks[0].Outputs[?OutputKey=='WebBucketName'].OutputValue" --output text)"
DIST_ID="$(aws cloudformation describe-stacks --stack-name "$STACK_NAME" --region "$REGION" --profile "$PROFILE" --query "Stacks[0].Outputs[?OutputKey=='WebDistributionId'].OutputValue" --output text)"
LIVE_URL="$(aws cloudformation describe-stacks --stack-name "$STACK_NAME" --region "$REGION" --profile "$PROFILE" --query "Stacks[0].Outputs[?OutputKey=='LiveDemoUrl'].OutputValue" --output text)"

aws s3 sync dist/ "s3://${BUCKET}/" --delete --profile "$PROFILE" --region "$REGION"
aws cloudfront create-invalidation --distribution-id "$DIST_ID" --paths "/*" --profile "$PROFILE" >/dev/null

echo "6/6 Checking live endpoint health..."
curl -fsS "${LIVE_URL}/api/v1/health" || echo "CloudFront still propagating — retry ${LIVE_URL}/api/v1/health in 2-5 min."

echo ""
echo "Live Demo URL: ${LIVE_URL}"
echo "Teardown cmd:  sam delete --stack-name ${STACK_NAME} --region ${REGION} --profile ${PROFILE}"
