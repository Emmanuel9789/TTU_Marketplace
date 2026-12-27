# TTU Marketplace

TTU Marketplace is a web application I built for the Texas Tech University community to buy and sell items such as textbooks, furniture, electronics, and school supplies.

I started this project because I wanted a marketplace specifically for the TTU community. I also wanted to gain practical experience with AWS, backend development, cloud infrastructure, and application security outside of my coursework.

Access requires a verified @ttu.edu email address.

## Features

- Account registration and email verification
- User profiles
- Creating, editing, browsing, and saving listings
- Direct messaging between users
- Search by listing or user
- Notifications, privacy settings, and user blocking
- Support tickets and reporting
- Administrator dashboard and moderation

## Technologies

| Technology | Purpose |
| --- | --- |
| HTML, CSS, JavaScript | Frontend |
| Python | Backend development |
| AWS Lambda | Backend functions |
| Amazon API Gateway | HTTP APIs |
| Amazon Cognito | Authentication and email verification |
| Amazon DynamoDB | Application database |
| Amazon S3 | Website hosting and image storage |
| Amazon CloudFront | Website distribution |
| AWS IAM | Access management and permissions |
| Amazon CloudWatch | Logging and troubleshooting |
| GitHub Actions | Automated validation and deployment |

## Architecture

```text
Browser
  |
  |-- CloudFront --> S3 (Frontend)
  |
  |-- Cognito (Authentication)
  |     |-- Pre Sign-up Lambda
  |     |-- Post Confirmation Lambda --> DynamoDB
  |
  |-- API Gateway --> Lambda --> DynamoDB
                        |
                        --> S3 (Image storage)
```

The frontend communicates with the backend through API Gateway. Protected requests require Cognito access tokens, and Lambda functions handle the application's business logic and database operations.

Image uploads use temporary presigned URLs rather than making the image storage bucket publicly writable.

## Development

Some of the main areas I've worked on throughout this project include:

- Designing the application's architecture and DynamoDB tables.
- Developing and integrating REST-like HTTP API endpoints.
- Configuring authentication and server-side access restrictions.
- Implementing profile, listing, messaging, and moderation functionality.
- Managing IAM roles and permissions for Lambda functions.
- Hosting the frontend using S3 and CloudFront.
- Setting up automated validation and deployment using GitHub Actions.
- Troubleshooting authentication, email delivery, permissions, and backend integration issues.

The project originally used Firebase for email verification and Cognito for user authentication. After experiencing email delivery issues, I migrated the registration process entirely to Cognito.

The migration involved implementing Lambda triggers for TTU email restrictions and profile creation, updating the registration flow, and removing the old registration endpoints and AWS resources while preserving existing marketplace accounts and functionality.

## Project Structure

```text
TTU_Marketplace/
├── backend/       # Lambda function source code
├── css/           # Stylesheets
├── js/            # Frontend JavaScript
├── images/        # Website images
├── scripts/       # Build scripts
├── tests/         # Project validation
├── .github/       # CI/CD workflows
└── *.html         # Website pages
```

## Running Locally

The frontend can be opened using VS Code Live Server. A configured AWS backend and Cognito account are required to use the application's full functionality.

Backend functions are deployed separately from the frontend.

## Current Status

The marketplace is deployed on AWS and is currently undergoing student beta testing. I'm continuing to improve security, reliability, usability, and performance as the project develops.

## Disclaimer

TTU Marketplace is an independent student project and is not officially affiliated with Texas Tech University.
