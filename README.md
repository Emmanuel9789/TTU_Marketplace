# TTU Marketplace

TTU Marketplace is a web application for Texas Tech University students to buy and sell items within their campus community. The idea is to make it easier to find textbooks, furniture, electronics and other items without relying on unrelated public marketplaces.

Access is designed around verified `@ttu.edu` email addresses.

## Features

- Student accounts and editable profiles
- Create, edit, browse and save listings
- Listing photos and seller profiles
- Direct and listing-based messaging
- Search for listings or students from one search bar
- Message notifications, privacy settings and blocking
- Reporting, support tickets and administrator moderation

## Tech stack

| Area | Technology |
| --- | --- |
| Frontend | HTML, CSS, JavaScript |
| Backend | Python, AWS Lambda, API Gateway HTTP API |
| Database | Amazon DynamoDB |
| Authentication | Amazon Cognito (email verification and authentication) |
| Image storage | Amazon S3 |
| Permissions and configuration | AWS IAM and Lambda environment configuration |
| Logging | Amazon CloudWatch |

## Architecture

```text
Browser ── CloudFront ── S3 (website)
   │
   ├── Cognito (sign-up, email code, login)
   │      ├── Pre Sign-up Lambda (TTU email restriction)
   │      └── Post Confirmation Lambda ── DynamoDB (profiles)
   │
   └── API Gateway (JWT authorizer) ── Lambda ── DynamoDB
                                          │
                                          └── S3 (private images)
```

Cognito sends verification codes and manages marketplace accounts and login. The pre-sign-up trigger rejects non-TTU email addresses without auto-confirming them. After successful sign-up confirmation, the post-confirmation trigger initializes the marketplace profile. Protected API requests use Cognito access tokens; the backend also checks verified TTU membership and account status. Images are uploaded to private S3 storage using temporary presigned URLs.

## Project structure

```text
TTU_Marketplace/
├── home.html
├── messages.html
├── settings.html
├── admin.html
├── css/
├── js/
├── images/
└── backend/
```

The frontend is written without a JavaScript framework. Backend functions are deployed separately to AWS Lambda.

## Running locally

1. Clone the repository and open the project folder in VS Code.
2. Open the website using the Live Server extension (or another local HTTP server).
3. Configure the frontend to use your API Gateway endpoint and Cognito public app client.
4. Configure the corresponding AWS resources and allow the local origin in API and media CORS settings.

The application requires a configured backend and an authorized account. It is not a standalone static demo. Do not commit credentials, secrets, private keys, Lambda environment dumps, or deployment ZIPs.

## Development status

The marketplace is hosted on S3 and CloudFront. Cognito email-code registration has replaced the legacy Firebase flow. Multi-user integration, email delivery, security, and accessibility checks remain ongoing. The GitHub deployment workflow publishes the frontend only; Lambda source changes require a separate reviewed deployment.

## Disclaimer

This is an independent student project and is not an official Texas Tech University service.
