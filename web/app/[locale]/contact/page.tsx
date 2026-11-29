import { useTranslations } from 'next-intl';
import ContactForm from '@/components/ContactForm';
import { staticPageMetadata } from '@/lib/seo';

// <title>, description, canonical and Open Graph / Twitter share tags (lib/seo.ts).
export const generateMetadata = staticPageMetadata('/contact', 'contact');

// Offices shown under the email. Label/address text: Contact.<key>Label / <key>Address in messages/*.json.
const OFFICES = [
  {
    key: 'tiruppur',
    // The TRAKWAY TECHNOLOGIES Google Maps listing (share link).
    mapUrl: 'https://maps.app.goo.gl/ZJxxRkKKF8pyVKEdA',
    embedUrl: 'https://maps.google.com/maps?q=11.1125516,77.2956483&z=17&output=embed'
  }
] as const;

export default function ContactPage() {
  const t = useTranslations('Contact');

  return (
    <div>
      <section className="bg-brand-50 py-16">
        <div className="mx-auto grid max-w-7xl gap-12 px-4 md:grid-cols-2 md:items-start">
          <div>
            <svg
              className="h-10 w-10 text-gray-900"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={1.5}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M2.25 6.75c0-.966.784-1.75 1.75-1.75h16c.966 0 1.75.784 1.75 1.75v10.5c0 .966-.784 1.75-1.75 1.75H4A1.75 1.75 0 0 1 2.25 17.25V6.75Z"
              />
              <path strokeLinecap="round" strokeLinejoin="round" d="m3 6.5 9 6.25L21 6.5" />
            </svg>

            <h1 className="mt-6 text-2xl font-extrabold text-gray-900 sm:text-3xl">
              {t('subheading')}
            </h1>

            <a
              href={`mailto:${t('emailValue')}`}
              className="mt-3 inline-block text-xl font-bold text-brand-600 underline decoration-2 underline-offset-4 hover:text-brand-700 sm:text-2xl"
            >
              {t('emailValue')}
            </a>

            <p className="mt-4 text-sm font-semibold text-gray-700">{t('orFormText')}</p>

            <div className="mt-10">
              <h2 className="text-lg font-extrabold text-gray-900">{t('officesHeading')}</h2>
              <ul className="mt-4 space-y-4">
                {OFFICES.map((office) => (
                  <li key={office.key} className="flex gap-3 rounded-xl bg-white p-4 shadow-sm ring-1 ring-gray-100">
                    <svg
                      className="mt-0.5 h-5 w-5 shrink-0 text-brand-600"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={1.8}
                      aria-hidden="true"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 21s-7-6.2-7-11.5a7 7 0 1 1 14 0C19 14.8 12 21 12 21Z" />
                      <circle cx="12" cy="9.5" r="2.5" />
                    </svg>
                    <div>
                      <p className="text-sm font-bold text-gray-900">{t(`${office.key}Label`)}</p>
                      <address className="mt-1 text-sm not-italic leading-6 text-gray-600">
                        {t(`${office.key}Address`)}
                      </address>
                      <a
                        href={office.mapUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2 inline-block text-sm font-semibold text-brand-600 hover:text-brand-700"
                      >
                        {t('directions')} →
                      </a>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div>
            <h2 className="text-2xl font-extrabold text-gray-900 sm:text-3xl">{t('heading')}</h2>
            <div className="mt-8">
              <ContactForm />
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-12">
        <iframe
          src={OFFICES[0].embedUrl}
          className="h-[400px] w-full rounded-2xl border-0"
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
          title="Trakway Technologies location"
        />

   
      </section>
    </div>
  );
}
