export async function readApiResponse(response, path) {
  const result = await response.json().catch(() => ({}));
  if (response.ok) return result;
  console.warn('Marketplace API request failed', { path: path.split('?')[0], status: response.status });
  const messages = {
    401: 'We could not connect to your account. Please try again.',
    403: 'This action is currently unavailable for your account.',
    404: 'The requested information is not available.',
    429: 'Please wait a moment and try again.'
  };
  const adminMfa = path.startsWith('/admin/') && response.status === 403 && ['Administrator MFA required. Sign out and sign in again.','Session revoked. Sign in again.','Administrator authenticator required.'].includes(result.message);
  const membership = response.status === 403 && result.message === "A verified TTU email address is required.";
  const error = new Error(((adminMfa || membership) ? result.message : messages[response.status]) || (response.status >= 500 ? 'This service is temporarily unavailable. Please try again.' : result.message || 'Request failed. Please try again.'));
  error.status = response.status;
  throw error;
}
