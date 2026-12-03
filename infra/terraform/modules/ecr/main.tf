locals {
  tags = {
    Project     = var.project
    Environment = var.environment
  }
}

#tfsec:ignore:AVD-AWS-0033 R02: AWS-managed encryption default; per-repo CMK adds key/API cost, needs approval.
resource "aws_ecr_repository" "api" {
  name                 = "${var.project}-${var.environment}-api"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
  encryption_configuration {
    encryption_type = "AES256"
  }
  tags = local.tags
}

#tfsec:ignore:AVD-AWS-0033 R02: AWS-managed encryption default; per-repo CMK adds key/API cost, needs approval.
resource "aws_ecr_repository" "admin" {
  name                 = "${var.project}-${var.environment}-admin"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
  encryption_configuration {
    encryption_type = "AES256"
  }
  tags = local.tags
}

#tfsec:ignore:AVD-AWS-0033 R02: AWS-managed encryption default; per-repo CMK adds key/API cost, needs approval.
resource "aws_ecr_repository" "worker" {
  name                 = "${var.project}-${var.environment}-worker"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration {
    scan_on_push = true
  }
  encryption_configuration {
    encryption_type = "AES256"
  }
  tags = local.tags
}

resource "aws_ecr_lifecycle_policy" "api" {
  repository = aws_ecr_repository.api.name
  policy     = jsonencode({ rules = [{ rulePriority = 1, description = "keep last 10", selection = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 10 }, action = { type = "expire" } }] })
}

resource "aws_ecr_lifecycle_policy" "admin" {
  repository = aws_ecr_repository.admin.name
  policy     = jsonencode({ rules = [{ rulePriority = 1, description = "keep last 10", selection = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 10 }, action = { type = "expire" } }] })
}

resource "aws_ecr_lifecycle_policy" "worker" {
  repository = aws_ecr_repository.worker.name
  policy     = jsonencode({ rules = [{ rulePriority = 1, description = "keep last 10", selection = { tagStatus = "any", countType = "imageCountMoreThan", countNumber = 10 }, action = { type = "expire" } }] })
}
