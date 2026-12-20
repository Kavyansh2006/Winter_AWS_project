param(
  [string]$Profile = "fogroute",
  [string]$Region = "ap-south-1",
  [string]$StackName = "fogroute-dev",
  [ValidateSet("dev", "prod")]
  [string]$StageName = "dev",
  [ValidateSet("mock", "sns")]
  [string]$AlertSenderMode = "mock"
)

$ErrorActionPreference = "Stop"

$awsCmd = Get-Command aws -ErrorAction SilentlyContinue
$aws = if ($awsCmd) { $awsCmd.Source } else { "$env:LOCALAPPDATA\Programs\Amazon\AWSCLIV2\aws.exe" }
$samCmd = Get-Command sam -ErrorAction SilentlyContinue
$sam = if ($samCmd) { $samCmd.Source } else { "C:\Program Files\Amazon\AWSSAMCLI\bin\sam.cmd" }

if (-not (Test-Path $aws)) { throw "AWS CLI v2 not found. Install Amazon.AWSCLI first." }
if (-not (Test-Path $sam)) { throw "AWS SAM CLI not found. Install Amazon.SAM-CLI first." }

Write-Host "1/6 Checking AWS authentication and Free Plan status..."
& $aws sts get-caller-identity --profile $Profile --region $Region | Out-Null
if ($LASTEXITCODE -ne 0) { throw "AWS authentication failed. Run: aws login --region $Region --profile $Profile" }

$planJson = & $aws freetier get-account-plan-state --profile $Profile --region $Region | ConvertFrom-Json
if ($planJson.accountPlanStatus -eq "NOT_STARTED") {
  throw "AWS project is still NOT_STARTED. Wait for AWS Support activation before deploying."
}

Write-Host "2/6 Building and verifying artifacts..."
npm run build
if ($LASTEXITCODE -ne 0) { throw "npm run build failed." }
npm run verify
if ($LASTEXITCODE -ne 0) { throw "npm run verify failed." }

Write-Host "3/6 Validating SAM template..."
& $sam validate --template infra/template.yaml --region $Region
if ($LASTEXITCODE -ne 0) { throw "sam validate failed." }

Write-Host "4/6 Deploying CloudFormation stack '$StackName' in $Region (AlertSenderMode=$AlertSenderMode)..."
& $sam deploy `
  --template-file infra/template.yaml `
  --stack-name $StackName `
  --region $Region `
  --profile $Profile `
  --resolve-s3 `
  --capabilities CAPABILITY_IAM `
  --no-fail-on-empty-changeset `
  --parameter-overrides "StageName=$StageName DataProvider=demo AlertSenderMode=$AlertSenderMode DefaultTransferMinutes=15 StaleAfterSeconds=600"
if ($LASTEXITCODE -ne 0) { throw "sam deploy failed." }

Write-Host "5/6 Uploading dist/ to private S3 bucket and invalidating CloudFront..."
$outputs = & $aws cloudformation describe-stacks --stack-name $StackName --region $Region --profile $Profile --query "Stacks[0].Outputs" | ConvertFrom-Json
$bucket = ($outputs | Where-Object { $_.OutputKey -eq "WebBucketName" }).OutputValue
$distId = ($outputs | Where-Object { $_.OutputKey -eq "WebDistributionId" }).OutputValue
$liveUrl = ($outputs | Where-Object { $_.OutputKey -eq "LiveDemoUrl" }).OutputValue

& $aws s3 sync dist/ "s3://$bucket/" --delete --profile $Profile --region $Region
if ($LASTEXITCODE -ne 0) { throw "S3 upload failed." }
& $aws cloudfront create-invalidation --distribution-id $distId --paths "/*" --profile $Profile | Out-Null

Write-Host "6/6 Checking live endpoint health..."
try {
  $health = Invoke-RestMethod -Uri "$liveUrl/api/v1/health" -TimeoutSec 15
  Write-Host "LIVE HEALTH OK: $($health | ConvertTo-Json -Compress)"
} catch {
  Write-Warning "CloudFront may still be propagating (usually 2-5 min). Check $liveUrl/api/v1/health shortly."
}

Write-Host ""
Write-Host "Live Demo URL: $liveUrl"
Write-Host "Teardown cmd:  sam delete --stack-name $StackName --region $Region --profile $Profile"
