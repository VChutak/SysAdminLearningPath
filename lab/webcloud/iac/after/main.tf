# The same setup after review. Each change answers one finding from posture.sh, and the
# two accepted findings are marked inline with the reason, so the scanner and the next
# reviewer both see the decision.

resource "aws_s3_bucket" "exports" {
  bucket = "example-shop-exports"
}

# Nothing in this bucket is public. People who need a file get a presigned URL that
# expires (aws s3 presign s3://example-shop-exports/FILE --expires-in 3600).
resource "aws_s3_bucket_public_access_block" "exports" {
  bucket                  = aws_s3_bucket.exports.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "exports" {
  bucket = aws_s3_bucket.exports.id
  versioning_configuration { status = "Enabled" }
}

resource "aws_s3_bucket_logging" "exports" {
  bucket        = aws_s3_bucket.exports.id
  target_bucket = "example-shop-access-logs"
  target_prefix = "exports/"
}

# Accepted: S3 encrypts every object by default (SSE-S3); a customer managed key adds
# cost and key administration that this data (order exports) does not need.
# Reviewed by platform-team, 2026-12. Revisit if exports start to hold personal data.
#trivy:ignore:AWS-0132
resource "aws_s3_bucket_server_side_encryption_configuration" "exports" {
  bucket = aws_s3_bucket.exports.id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}

resource "aws_iam_role" "web" {
  name = "shop-web"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "ec2.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

# Only what the server does: write new exports under one prefix. It cannot list
# buckets, read objects or delete anything.
resource "aws_iam_role_policy" "web" {
  role = aws_iam_role.web.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "s3:PutObject"
      Resource = "${aws_s3_bucket.exports.arn}/exports/*"
    }]
  })
}

# Admins connect with SSM Session Manager (logged, no open port), not SSH.
resource "aws_iam_role_policy_attachment" "ssm" {
  role       = aws_iam_role.web.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_instance_profile" "web" {
  role = aws_iam_role.web.name
}

resource "aws_security_group" "web" {
  name        = "shop-web"
  description = "shop web server"
  ingress {
    description = "web traffic from the internet"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
  # Accepted: the server must reach OS package mirrors, SSM and S3 over HTTPS, so egress
  # is limited to port 443. Next step: VPC endpoints for SSM and S3, and a package proxy.
  #trivy:ignore:AWS-0104
  egress {
    description = "HTTPS out: package updates, SSM, S3"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

resource "aws_instance" "web" {
  ami                    = "ami-0123456789abcdef0"
  instance_type          = "t3.small"
  iam_instance_profile   = aws_iam_instance_profile.web.name
  vpc_security_group_ids = [aws_security_group.web.id]
  # IMDSv2 only: every metadata request needs a session token from a PUT request, which a
  # proxy forwarding a GET cannot obtain; hop limit 1 keeps containers on the host out.
  metadata_options {
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
    http_endpoint               = "enabled"
  }
  root_block_device {
    encrypted = true
  }
}
