# Assets de développement : copie des dossiers que git ne suit pas (assets-source, et les modèles, sons, musiques et
# catalogues de packages/client/public), pour les retrouver depuis n'importe quel poste de développement
# (npm run assets:push / assets:pull, voir scripts/sync-dev-assets.ts). Ce sont des assets sous licence, non
# redistribuables : bucket privé, jamais servi par Cloudflare (contrairement au bucket des assets de production).
resource "aws_s3_bucket" "dev_assets" {
  bucket = "arena-dev-assets-${data.aws_caller_identity.current.account_id}"
}

resource "aws_s3_bucket_ownership_controls" "dev_assets" {
  bucket = aws_s3_bucket.dev_assets.id
  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "dev_assets" {
  bucket = aws_s3_bucket.dev_assets.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "dev_assets" {
  bucket                  = aws_s3_bucket.dev_assets.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# Versions gardées : un envoi qui écrase ou supprime un fichier par erreur se rattrape pendant 30 jours.
resource "aws_s3_bucket_versioning" "dev_assets" {
  bucket = aws_s3_bucket.dev_assets.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "dev_assets" {
  bucket = aws_s3_bucket.dev_assets.id
  rule {
    id     = "anciennes-versions"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration {
      noncurrent_days = 30
    }
    expiration {
      expired_object_delete_marker = true
    }
    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }

  depends_on = [aws_s3_bucket_versioning.dev_assets]
}

resource "aws_s3_bucket_policy" "dev_assets" {
  bucket = aws_s3_bucket.dev_assets.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "HttpsOnly"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:*"
      Resource  = [aws_s3_bucket.dev_assets.arn, "${aws_s3_bucket.dev_assets.arn}/*"]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })

  depends_on = [aws_s3_bucket_public_access_block.dev_assets]
}

# Utilisateur des orbs Amp (machines de développement dans le cloud), avec AWS_ACCESS_KEY_ID et AWS_SECRET_ACCESS_KEY
# rangés dans les secrets Amp. La clé d'accès se crée à la main dans la console IAM (pas par Terraform : elle serait
# écrite dans l'état). Lecture de ce bucket (npm run assets:pull) et ajout de fichiers (npm run assets:push, voir
# dev_assets_push plus bas) ; publication des assets de production, voir assets.tf ; lecture de la télémétrie, voir
# orb_telemetry_read plus bas. Ni suppression, ni autre écriture.
resource "aws_iam_user" "dev_assets_reader" {
  name = "arena-orb-assets"
}

resource "aws_iam_user_policy" "dev_assets_reader" {
  name = "lecture-assets-dev"
  user = aws_iam_user.dev_assets_reader.name

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "ListBucket"
        Effect   = "Allow"
        Action   = "s3:ListBucket"
        Resource = aws_s3_bucket.dev_assets.arn
      },
      {
        Sid      = "ReadObjects"
        Effect   = "Allow"
        Action   = "s3:GetObject"
        Resource = "${aws_s3_bucket.dev_assets.arn}/*"
      },
    ]
  })
}

# Envoi depuis les orbs Amp (npm run assets:push, décidé le 2026-12-11) : ajouter ou remplacer des fichiers, sans en
# supprimer (pas de --delete depuis un orb). Le bucket est versionné : une version remplacée se récupère pendant
# 30 jours (voir la règle de cycle de vie plus haut).
resource "aws_iam_user_policy" "dev_assets_push" {
  name = "envoi-assets-dev"
  user = aws_iam_user.dev_assets_reader.name

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "PutObjects"
        Effect   = "Allow"
        Action   = ["s3:PutObject", "s3:AbortMultipartUpload"]
        Resource = "${aws_s3_bucket.dev_assets.arn}/*"
      },
    ]
  })
}

# Lecture de la télémétrie du jeu depuis les orbs Amp (décidé le 2026-12-12), pour lire l'entonnoir du tutoriel et les
# autres tableaux : requêtes Logs Insights et lecture des événements du groupe /arena/events (voir observability.tf),
# tableau de bord et métriques. Rien en écriture. Les événements portent l'identifiant de visiteur tiré au hasard, ni IP
# ni pseudo. GetQueryResults, StopQuery, DescribeLogGroups et GetMetricData ne se restreignent pas à une ressource.
resource "aws_iam_user_policy" "orb_telemetry_read" {
  name = "lecture-telemetrie"
  user = aws_iam_user.dev_assets_reader.name

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "QueryEvents"
        Effect   = "Allow"
        Action   = ["logs:StartQuery", "logs:FilterLogEvents", "logs:GetLogEvents"]
        Resource = [aws_cloudwatch_log_group.events.arn, "${aws_cloudwatch_log_group.events.arn}:*"]
      },
      {
        Sid      = "QueryResults"
        Effect   = "Allow"
        Action   = ["logs:GetQueryResults", "logs:StopQuery", "logs:DescribeLogGroups", "cloudwatch:GetMetricData"]
        Resource = "*"
      },
      {
        Sid      = "Dashboard"
        Effect   = "Allow"
        Action   = "cloudwatch:GetDashboard"
        Resource = aws_cloudwatch_dashboard.main.dashboard_arn
      },
    ]
  })
}
