#!/bin/bash
# Inventrix interim deploy - 현재 코드를 그대로 S3에 올리고 단일 EC2 CloudFormation stack으로 실행.
# 코드는 수정하지 않습니다. 실제 AWS 리소스를 생성하므로 비용이 발생합니다.
set -euo pipefail

# 스크립트 위치 기준으로 repo 루트(inventrix-code) 계산: infra/current-code -> ../../
cd "$(dirname "${BASH_SOURCE[0]}")"
REPO_ROOT="$(cd ../.. && pwd)"

# ------- 설정 (환경변수로 override 가능) -------
STACK_NAME="${STACK_NAME:-inventrix-interim}"
AWS_REGION="${AWS_REGION:-ap-northeast-2}"
AWS_PROFILE="${AWS_PROFILE:-default}"
INSTANCE_TYPE="${INSTANCE_TYPE:-t3.small}"
ARTIFACT_KEY="${ARTIFACT_KEY:-inventrix/app.tar.gz}"
ALLOWED_CIDR="${ALLOWED_CIDR:-0.0.0.0/0}"
BEDROCK_REGION="${BEDROCK_REGION:-$AWS_REGION}"
# ArtifactBucket / VpcId / SubnetId / JwtSecret 는 아래에서 자동 탐지 또는 입력.

AWS_OPTS="--region $AWS_REGION --profile $AWS_PROFILE"
TEMPLATE_FILE="template.yaml"

echo "=== Inventrix interim 배포 (현재 코드 그대로) ==="
echo "Stack: $STACK_NAME | Region: $AWS_REGION | Profile: $AWS_PROFILE"
echo ""

ACCOUNT_ID="$(aws sts get-caller-identity $AWS_OPTS --query Account --output text)"

# ------- 1) Artifact 버킷 준비 -------
ARTIFACT_BUCKET="${ARTIFACT_BUCKET:-inventrix-artifacts-${ACCOUNT_ID}-${AWS_REGION}}"
if ! aws s3api head-bucket --bucket "$ARTIFACT_BUCKET" $AWS_OPTS 2>/dev/null; then
  echo "artifact 버킷 생성: $ARTIFACT_BUCKET"
  if [ "$AWS_REGION" = "us-east-1" ]; then
    aws s3api create-bucket --bucket "$ARTIFACT_BUCKET" $AWS_OPTS
  else
    aws s3api create-bucket --bucket "$ARTIFACT_BUCKET" \
      --create-bucket-configuration LocationConstraint="$AWS_REGION" $AWS_OPTS
  fi
else
  echo "기존 artifact 버킷 사용: $ARTIFACT_BUCKET"
fi

# ------- 2) 현재 코드 패키징 -------
echo "현재 코드 패키징 중 (node_modules/dist/.git/*.db/*.pem/aidlc-docs/.kiro 제외)..."
TMP_TAR="$(mktemp -t inventrix-app.XXXXXX).tar.gz"
tar czf "$TMP_TAR" -C "$REPO_ROOT" \
  --exclude='node_modules' \
  --exclude='**/node_modules' \
  --exclude='dist' \
  --exclude='**/dist' \
  --exclude='.git' \
  --exclude='*.db' \
  --exclude='*.pem' \
  --exclude='aidlc-docs' \
  --exclude='.kiro' \
  --exclude='setup_info.txt' \
  --exclude='infra' \
  .
echo "패키지 생성: $TMP_TAR"

# ------- 3) 업로드 -------
echo "S3 업로드: s3://$ARTIFACT_BUCKET/$ARTIFACT_KEY"
aws s3 cp "$TMP_TAR" "s3://$ARTIFACT_BUCKET/$ARTIFACT_KEY" $AWS_OPTS
rm -f "$TMP_TAR"

# ------- 4) VPC / Subnet 자동 탐지 (default VPC의 첫 public subnet) -------
if [ -z "${VPC_ID:-}" ]; then
  VPC_ID="$(aws ec2 describe-vpcs $AWS_OPTS --filters Name=isDefault,Values=true --query 'Vpcs[0].VpcId' --output text)"
fi
if [ "$VPC_ID" = "None" ] || [ -z "$VPC_ID" ]; then
  echo "ERROR: default VPC를 찾지 못했습니다. VPC_ID 환경변수로 지정하세요."
  exit 1
fi
if [ -z "${SUBNET_ID:-}" ]; then
  SUBNET_ID="$(aws ec2 describe-subnets $AWS_OPTS \
    --filters Name=vpc-id,Values="$VPC_ID" Name=map-public-ip-on-launch,Values=true \
    --query 'Subnets[0].SubnetId' --output text)"
fi
if [ "$SUBNET_ID" = "None" ] || [ -z "$SUBNET_ID" ]; then
  echo "ERROR: public subnet을 찾지 못했습니다. SUBNET_ID 환경변수로 지정하세요."
  exit 1
fi
echo "VPC: $VPC_ID | Subnet: $SUBNET_ID"

# ------- 5) 확인 후 배포 -------
echo ""
echo "=== 배포 구성 ==="
echo "Instance:      $INSTANCE_TYPE"
echo "AllowedCidr:   $ALLOWED_CIDR"
echo "BedrockRegion: $BEDROCK_REGION"
echo "Artifact:      s3://$ARTIFACT_BUCKET/$ARTIFACT_KEY"
echo ""
read -p "CloudFormation stack '$STACK_NAME' 을 배포할까요? (yes/no): " CONFIRM
if [ "$CONFIRM" != "yes" ]; then
  echo "배포 취소됨."
  exit 0
fi

aws cloudformation deploy $AWS_OPTS \
  --stack-name "$STACK_NAME" \
  --template-file "$TEMPLATE_FILE" \
  --capabilities CAPABILITY_IAM \
  --parameter-overrides \
    InstanceType="$INSTANCE_TYPE" \
    VpcId="$VPC_ID" \
    SubnetId="$SUBNET_ID" \
    AllowedCidr="$ALLOWED_CIDR" \
    ArtifactBucket="$ARTIFACT_BUCKET" \
    ArtifactKey="$ARTIFACT_KEY" \
    BedrockRegion="$BEDROCK_REGION" \
    JwtSecret="${JWT_SECRET:-}"

echo ""
echo "=== 배포 완료. Outputs ==="
aws cloudformation describe-stacks $AWS_OPTS --stack-name "$STACK_NAME" \
  --query 'Stacks[0].Outputs' --output table

echo ""
echo "앱 부팅(설치·빌드)에 수 분 걸립니다. Outputs의 AppUrl 로 접속하세요."
echo "인스턴스 접속(키 불필요): aws ssm start-session --target <InstanceId> --region $AWS_REGION --profile $AWS_PROFILE"
echo "user-data 로그: /var/log/inventrix-userdata.log"
echo ""
echo "기본 계정 (현재 코드 seed): admin@inventrix.com / admin123, customer@inventrix.com / customer123"
