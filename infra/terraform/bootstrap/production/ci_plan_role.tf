// R02-M: read-only CI role for `terraform plan` on pull requests.
// Trust is limited to the pull_request event; the role cannot write
// infrastructure. No long-lived AWS keys are used anywhere.
resource "aws_iam_role" "github_plan" {
  name = "${var.project}-${var.environment}-github-plan"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = aws_iam_openid_connect_provider.github.arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = {
          "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
        }
        StringEquals = {
          "token.actions.githubusercontent.com:sub" = "repo:${var.github_org}/${var.github_repo}:pull_request"
        }
      }
    }]
  })
  tags = local.tags
}

resource "aws_iam_role_policy_attachment" "github_plan_readonly" {
  role       = aws_iam_role.github_plan.name
  policy_arn = "arn:aws:iam::aws:policy/ReadOnlyAccess"
}

// Plan needs read access to the state bucket plus lock-table access
// (plan acquires a state lock unless run with -lock=false).
#tfsec:ignore:AVD-AWS-0057 R02: bucket /* object ARN is the least-privilege pattern (no Action wildcards).
resource "aws_iam_role_policy" "github_plan_state" {
  name = "${var.project}-${var.environment}-github-plan-state"
  role = aws_iam_role.github_plan.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["s3:ListBucket", "s3:GetObject"]
        Resource = [aws_s3_bucket.state.arn, "${aws_s3_bucket.state.arn}/*"]
      },
      {
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:DeleteItem"]
        Resource = [aws_dynamodb_table.lock.arn]
      }
    ]
  })
}

output "plan_role_arn" {
  description = "Read-only CI role ARN for PR plans (GitHub OIDC)."
  value       = aws_iam_role.github_plan.arn
}
