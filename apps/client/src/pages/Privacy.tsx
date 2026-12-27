import { Link } from 'react-router-dom';
import SEO from '../components/SEO';

const businessName = import.meta.env.VITE_PRIVACY_BUSINESS_NAME || 'Waddell Sound & Lights';
const contact = import.meta.env.VITE_PRIVACY_CONTACT_EMAIL || '';
const effectiveDate = import.meta.env.VITE_PRIVACY_EFFECTIVE_DATE || 'December 26, 2026';
const linkClassName = 'text-neutral-600 no-underline transition-colors hover:text-neutral-200 hover:underline focus-visible:text-neutral-100 focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-300';

export default function Privacy() {
  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100">
      <SEO
        path="/privacy"
        title="Privacy policy | Waddell Sound & Lights"
        description="I keep the information needed to plan and run your show. I don't sell your personal information."
      />
      <article className="mx-auto max-w-2xl px-5 py-12 sm:px-6 sm:py-16">
        <header className="mb-10 space-y-4">
          <p className="text-sm font-medium text-amber-300">{businessName}</p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Privacy policy</h1>
          <p className="text-lg leading-8 text-neutral-200">
            I keep the information I need to plan and run your show. I don’t sell your personal information.
          </p>
          <p className="text-sm text-neutral-400">Effective date: {effectiveDate}</p>
        </header>

        <div className="space-y-8 text-base leading-7 text-neutral-200">
          <section className="space-y-2">
            <h2 className="text-xl font-semibold text-white">What I keep and why</h2>
            <p>
              This includes your contact details, our messages, show dates and requirements, quotes,
              contracts, and payment records. I use these details to answer your questions, prepare
              for your show, provide the services you book, and keep the related business records.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-semibold text-white">Who handles your information</h2>
            <p>
              I don’t sell or rent your personal information. Services I use to run the website,
              deliver email, and manage show paperwork may process the information needed for that
              work. Tools that help me prepare quotes or messages may also process relevant details.
            </p>
            <p>
              If you contact me through a social platform, that platform also handles your messages
              under its own privacy policy. This website uses sign-in cookies and basic activity
              data to keep it working and understand how it’s used.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-semibold text-white">Keeping and removing records</h2>
            <p>
              I keep information while I need it to manage your show, handle follow-up questions,
              and maintain required business records. You can ask me to correct or delete your
              information. Some records may need to be kept for accounting or other legal requirements.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-xl font-semibold text-white">Questions or requests</h2>
            <p>
              {contact ? (
                <a className={linkClassName} href={`mailto:${contact}`}>
                  Email me at {contact}
                </a>
              ) : (
                <Link className={linkClassName} to="/contact">
                  Contact me
                </Link>
              )}{' '}
              if you have a privacy question or want to access, correct, or delete your information.
            </p>
          </section>
        </div>
      </article>
    </div>
  );
}
