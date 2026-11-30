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
| Authentication | Amazon Cognito, Firebase email verification |
| Image storage | Amazon S3 |
| Permissions and configuration | AWS IAM, Systems Manager Parameter Store |
| Logging | Amazon CloudWatch |

## Architecture

```text
Browser ── Cognito / Firebase email verification
   │
   └── API Gateway ── Lambda ── DynamoDB
                         │
                         └── S3 (private images)
```

Firebase is used during email verification. Cognito manages marketplace accounts and login. Protected API requests use Cognito access tokens. Images are uploaded to private S3 storage using temporary presigned URLs.

## Project structure

```text
TTU_Marketplace/
├── home.html
├── messages.html
├── settings.html
├── admin.html
├── css/
├── js/
└── images/
```

The frontend is written without a JavaScript framework. Backend functions are deployed separately to AWS Lambda.

## Running locally

1. Clone the repository and open the project folder in VS Code.
2. Open the website using the Live Server extension (or another local HTTP server).
3. Configure the frontend to use your API Gateway endpoint, Cognito app client and Firebase project.
4. Configure the corresponding AWS resources and allow the local origin in API and media CORS settings.

The application requires a configured backend and an authorized account. It is not a standalone static demo. Do not commit AWS credentials or Firebase service account keys.

## Development status

The main marketplace features are implemented and undergoing integration testing. New-account email verification and multi-user testing are still pending. Production hosting, final security and accessibility checks, and mobile applications are planned.

## Disclaimer

This is an independent student project and is not an official Texas Tech University service.
