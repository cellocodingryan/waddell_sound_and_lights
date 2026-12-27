# LinkedIn onboarding — issue #6

This branch provides the onboarding logo and privacy policy page requested by the
owner. LinkedIn API integration and messaging are deferred. No app registration,
access request, consent, deployment or live posting was performed.

## Logo

Upload `apps/client/public/images/brand/waddell-square.png`. It is an original
1254×1254 square PNG (448,890 bytes). This original high-resolution image is the
retained source; the existing site logo is unchanged. The generation prompt and
provenance are in `docs/brand/logo-prompt.md`.

LinkedIn's current Page specifications recommend 400×400 pixels, minimum 268×268,
PNG/JPEG, maximum 3 MB. The square image satisfies those minimum and file limits;
LinkedIn can scale it down for display. Check the developer app upload form too.
The asset contains no LinkedIn or Microsoft branding.

## Privacy policy link

The proposed stable public URL is **https://waddellsoundandlights.com/privacy**.
This branch adds the unauthenticated `/privacy` route and a sitewide footer link.
It is not live until this branch is merged and deployed. No production files
or deployment scripts were changed.

The page is explicitly marked **Draft for business review**. Confirm the legal
business identity, public privacy contact, service providers (including hosting,
email and the language-model deployment), retention and backup-deletion periods,
and request-handling practices. Finish the pending wording, then set the
`VITE_PRIVACY_*` build variables from `apps/client/.env.example`, including an
approved effective date. The page stays a draft until business name, contact, effective date, provider
notice and retention notice have all been supplied. Do not submit the draft as an effective
privacy policy for developer approval.

The draft describes current contact, booking, contracts, analytics, Instagram,
and AI-assisted task processing. LinkedIn functionality is described as planned,
with no claim that Page messages or publishing are currently enabled.

After deployment, open the HTTPS URL in a signed-out/private browser, verify the
footer link and final business details, and put that URL in the developer app.

## Developer onboarding follow-up

Create a new app associated with the company Page, with no other API products,
and have a Page super admin verify the app. Request Community Management
Development tier after confirming business email, legal name/address, website
and privacy policy. Record approval, grants and quotas before API work resumes.
Community Management approval is separate from Pages Messaging access. Page
messaging is currently documented through approved partner integrations.

## Verification

`npm --prefix apps/client test -- Linkedin.spec.ts`
`npm --prefix apps/client run build`

Sources checked 2026-12-26:
- https://www.linkedin.com/help/billing/answer/a563309
- https://learn.microsoft.com/en-us/linkedin/marketing/community-management/community-management-overview
- https://learn.microsoft.com/en-us/linkedin/marketing/community-management-app-review
- https://www.linkedin.com/help/linkedin/answer/a6246714
