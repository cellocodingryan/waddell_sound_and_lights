import SEO from '../components/SEO';
const businessName = import.meta.env.VITE_PRIVACY_BUSINESS_NAME || '';
const retention = import.meta.env.VITE_PRIVACY_RETENTION_NOTICE || '';
const providers = import.meta.env.VITE_PRIVACY_SERVICE_PROVIDERS || '';
const effectiveDate = import.meta.env.VITE_PRIVACY_EFFECTIVE_DATE || '';
const approved = import.meta.env.VITE_PRIVACY_POLICY_APPROVED === 'true' && Boolean(businessName && retention && providers
  && import.meta.env.VITE_PRIVACY_CONTACT_EMAIL && /^\d{4}-\d{2}-\d{2}$/.test(effectiveDate));
const contact = import.meta.env.VITE_PRIVACY_CONTACT_EMAIL || '';
export default function Privacy() {
  return <article className="mx-auto max-w-3xl space-y-6 px-5 py-12 text-white/80">
    <SEO path="/privacy" title="Privacy policy | Waddell Sound & Lights" description="How Waddell Sound & Lights handles website, booking, and connected social account data." />
    <h1 className="text-3xl font-semibold text-white">Privacy policy</h1>
    {!approved && <p role="status" className="rounded-xl border border-amber-300/40 p-4 text-amber-100">Draft for business review. Legal identity, privacy contact, service providers, retention and deletion practices must be confirmed before this policy is published as effective or submitted for developer approval.</p>}
    <p>{approved ? `Effective date: ${effectiveDate}` : 'Prepared December 26, 2026; not yet effective.'}</p>
    <section className="space-y-3"><h2 className="text-xl text-white">Who we are and how to contact us</h2>
      <p>{businessName || 'Waddell Sound & Lights'} operates this website and its booking and operations tools. For privacy questions or a request to access, correct or delete your information, {contact ? <a className="underline" href={`mailto:${contact}`}>contact {contact}</a> : <a className="underline" href="/contact">use our contact form</a>}.</p></section>
    <section className="space-y-3"><h2 className="text-xl text-white">Information we process</h2>
      <p>We receive names, email addresses, contact messages, event details, quotes, booking information, payments recorded by staff, contracts and signatures, and event media. Accounts use password hashes and session cookies. Website activity and technical request data help us understand traffic and maintain the service.</p>
      <p>When an authorized administrator connects a social account, we store authorization tokens and expiration information on the server. Instagram integration stores the connected account and publication history; Instagram inbox content is retrieved from Meta for display. The planned LinkedIn connection would use company Page authorization and published content. LinkedIn authorization, publishing and messaging are not enabled in this onboarding release. We will update this policy to describe actual LinkedIn processing before enabling those features.</p>
      <p>LinkedIn Page messaging is not enabled. We do not retrieve or store LinkedIn conversations through this integration. Connecting Community Management access does not enable messaging.</p></section>
    <section className="space-y-3"><h2 className="text-xl text-white">How we use and share information</h2>
      <p>We use information to respond to inquiries, prepare quotes, provide event services, administer bookings and contracts, maintain our records, and publish staff-approved marketing content. Social platforms receive the content staff choose to publish and process it under their own policies. Service providers operate email delivery, hosting and related infrastructure. Access is limited to the accounts and services needed for these purposes.</p>
      <p>AI-assisted quoting and marketing tools send relevant task information to the configured language-model service. Where enabled, automatic reply drafting sends limited recent email or Instagram conversation text to that service and stores editable drafts, missing-information notes, review actions and send outcomes. These drafts require staff approval before sending.</p>
      {providers ? <p>{providers}</p> : <p>The operator must confirm hosting, email delivery, model-service deployment and other service providers before this policy becomes effective.</p>}</section>
    <section className="space-y-3"><h2 className="text-xl text-white">Retention, deletion and disconnecting</h2>
      <p>Booking, contract, communication and publication records are retained in the application until removed through the applicable operations or an administrator handles a deletion request. Disconnecting a social account removes its saved local token. It does not remove already published posts or publication history. You may also revoke the app through your social platform account settings. Removing published content requires a separate confirmed deletion action.</p>
      <p>Contact us about deletion, access or corrections.</p>
      {retention ? <p>{retention}</p> : <p>Before publication, the business must confirm record retention periods, backup removal, legal retention obligations and the process and timing for handling requests.</p>}</section>
    <section className="space-y-3"><h2 className="text-xl text-white">Updates</h2><p>When practices change, we will revise this page and its effective date.</p></section>
  </article>;
}
