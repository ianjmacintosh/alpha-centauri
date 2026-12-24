/**
 * Minimal, unbranded HTML body for the sign-in code email. Customize once the
 * app has a brand identity.
 */

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

/**
 * Sign-in link with the email and OTP placed in the URL fragment (`#...`).
 * Fragments are never sent to servers, keeping the code out of access logs and
 * `Referer` headers; the `/login` page only prefills the form so email
 * security scanners following the link cannot consume the code.
 */
export function signInLink(origin: string, email: string, otp: string): string {
  return `${origin}/login#${new URLSearchParams({ email, code: otp })}`;
}

export function signInHtml(
  appName: string,
  origin: string,
  email: string,
  otp: string,
): string {
  const safeAppName = escapeHtml(appName);
  const link = escapeHtml(signInLink(origin, email, otp));
  const code = escapeHtml(otp);

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Your ${safeAppName} sign-in code</title>
  </head>
  <body style="margin:0;padding:24px;font-family:system-ui,-apple-system,sans-serif;color:#111827;background:#f9fafb;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:480px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:8px;padding:32px;">
      <tr>
        <td>
          <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;">Sign in to ${safeAppName}</h1>
          <p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#374151;">Enter this one-time code to continue. It expires in 60 minutes.</p>
          <p style="margin:0 0 24px;font-size:32px;font-weight:700;letter-spacing:6px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${code}</p>
          <p style="margin:0 0 24px;">
            <a href="${link}" style="display:inline-block;padding:10px 18px;background:#111827;color:#ffffff;text-decoration:none;border-radius:6px;font-size:14px;font-weight:600;">Continue to ${safeAppName}</a>
          </p>
          <p style="margin:0;font-size:13px;line-height:1.5;color:#6b7280;">If you didn't request this code, you can ignore this email.</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}
