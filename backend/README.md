# Lambda source (production Cognito registration)

Eight active Python 3.13 Lambda functions are represented here. The first-party Python files were extracted verbatim from the deployment ZIPs whose SHA-256 hashes matched the AWS configuration provided on 2026-12-27. The runtime handler is `lambda_function.lambda_handler`.

| Function | Responsibility |
| --- | --- |
| ttu-marketplace-pre-signup | Reject non-TTU email sign-up; no auto-confirmation |
| ttu-marketplace-post-confirmation | Create the verified student's initial DynamoDB profile |
| ttu-marketplace-get-profile | Read and update marketplace profiles |
| ttu-marketplace-listings | Listings, seller information and listing photos |
| ttu-marketplace-saved-items | Saved listings |
| ttu-marketplace-messaging | Conversations, messages, notifications, privacy and discovery |
| ttu-marketplace-support | Support and reporting |
| ttu-marketplace-admin | Admin and moderation operations, including MFA challenge completion |

Keep each function's helper modules in the same deployment package as its handler. Get-profile and listings use Pillow 12.2.0 (install a compatible Linux wheel for the actual Lambda architecture); other functions use the Python runtime and AWS SDK. Build the package separately from the public frontend. Preserve the deployed runtime, architecture, IAM, environment, Cognito trigger permissions and API integrations when updating functions. Do not upload these backend directories to the website bucket. Never commit secrets or real environment dumps.

The old Firebase registration Lambdas, registration routes, verification tables and credentials have been retired. Do not restore those endpoints from Git history. The frontend workflow does not deploy Lambda functions. Merging a documentation/backend-only change into main still triggers its normal frontend workflow, but it does not modify Lambda code.

Before changing a function, check the deployed version and preserve its configuration. User-pool triggers are not API Gateway routes; the existing JWT authorizer continues to protect marketplace APIs. The administrator MFA challenge completion endpoint retains its separate challenge validation.
