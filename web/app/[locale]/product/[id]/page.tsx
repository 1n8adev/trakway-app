import type { Metadata } from 'next';
import Script from 'next/script';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { fetchProduct } from '@/lib/api';
import ProductGallery from '@/components/product/ProductGallery';
import ProductBenefits from '@/components/product/ProductBenefits';
import ProductPackage from '@/components/product/ProductPackage';
import ProductBadges from '@/components/product/ProductBadges';
import ProductTabs from '@/components/product/ProductTabs';
import ProductVariantPicker, { PriceLine } from '@/components/product/ProductVariantPicker';
import AddToCart from '@/components/product/AddToCart';
import FaqSection from '@/components/FaqSection';
import { SignalIcon, CheckIcon, WhatsAppIcon } from '@/components/product/icons';
import { CONTACT_PHONE, whatsappUrl } from '@/lib/contact';
import { SITE_URL, pageMetadata } from '@/lib/seo';
import { formatPrice } from '@/lib/format';
import type { ProductDetails } from '@/lib/products';

type Params = Promise<{ locale: string; id: string }>;

const productUrl = (locale: string, slug: string) => `${SITE_URL}/${locale}/product/${slug}`;

// <head> tags from the admin "SEO" tab, falling back to the product name / short description.
// fetchProduct is cached, so the page below reuses this request.
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale, id } = await params;
  const product = await fetchProduct(id);
  if (!product) return {};

  const { seo } = product;
  // A custom SEO title is used as-is; otherwise "<name> | Trakway Technologies". The share image is
  // the product's main photo.
  return pageMetadata({
    locale,
    path: `/product/${product.slug}`,
    title: seo.title ?? product.name,
    absoluteTitle: !!seo.title,
    description: seo.description ?? (product.shortDescription || undefined),
    keywords: seo.keywords,
    canonical: seo.canonicalUrl ?? undefined,
    noindex: seo.noindex,
    images: product.images.slice(0, 1).map((src) => ({ url: src, alt: product.name }))
  });
}

// schema.org Product data so search engines can show price and availability.
function productJsonLd(product: ProductDetails, url: string) {
  const prices = product.variants.length ? product.variants.map((v) => v.price) : [product.price];
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const offer = { priceCurrency: 'INR', availability: 'https://schema.org/InStock', url };
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.name,
    description: product.seo.description ?? product.shortDescription,
    image: product.images,
    brand: { '@type': 'Brand', name: 'Trakway' },
    ...(product.category && { category: product.category.name }),
    offers:
      low === high
        ? { '@type': 'Offer', price: low, ...offer }
        : { '@type': 'AggregateOffer', lowPrice: low, highPrice: high, offerCount: prices.length, ...offer }
  };
}

export default async function ProductDetailsPage({ params }: { params: Params }) {
  const { locale, id } = await params;
  const t = await getTranslations('ProductDetails');

  // GET /api/products/{slug} — returns null on a 404, which we turn into Next's not-found page.
  const product = await fetchProduct(id);

  if (!product) notFound();

  // JSON-LD is serialized server-side; "<" is escaped so product text can't close the <script> tag.
  const jsonLd = JSON.stringify(productJsonLd(product, productUrl(locale, product.slug))).replace(/</g, '\\u003c');

  const hasVariants = product.variants.length > 0;
  // SIM / app badges + shipping note + divider: sits between the price and the variant options.
  const details = (
    <>
    <p className="mt-2 text-sm text-gray-500">
      {product.shippingFee > 0 ? t('shippingFeeNote', { fee: formatPrice(product.shippingFee) }) : t('shippingNote')}
    </p>
      {/* SIM included + Android / iOS app badges under the price — delete this block to remove them. */}
      <ProductBadges
        labels={{
          simIncluded: t('simIncluded'),
          simIncludedNote: t('simIncludedNote'),
          androidApp: t('androidApp'),
          androidAppNote: t('androidAppNote'),
          iosApp: t('iosApp'),
          iosAppNote: t('iosAppNote')
        }}
      />
      

      <div className="mt-5 border-t border-dashed border-gray-300" />
    </>
  );
  // Sits at the end of the quantity / Add to cart row.
  const whatsappButton = (
    <a
      href={whatsappUrl(`Hi, I'm interested in the ${product.name}.`)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t('whatsappAria')}
      title={t('whatsappAria')}
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-green-500 text-white transition hover:scale-105 hover:bg-green-600"
    >
      <WhatsAppIcon className="h-6 w-6" />
    </a>
  );
  const backHref = product.category ? `/products/${product.category.slug}` : '/products';

  return (

    <div>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
    {/* Admin "SEO" tab → Google tag / tracking scripts (validated by the API: <script> tags only, https src). */}
    {product.seo.scripts.map((s, i) =>
      s.src ? (
        <Script key={`seo-src-${i}`} id={s.id} src={s.src} strategy="afterInteractive" />
      ) : (
        <Script key={`seo-inline-${i}`} id={s.id ?? `product-seo-script-${i}`} type={s.type} strategy="afterInteractive">
          {s.content}
        </Script>
      )
    )}
    <div className="bg-gray-bread">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:py-10">
        <Link href={backHref} className="mb-4 inline-block text-sm text-gray-500 hover:text-brand-600 hover:underline">
          ← {t('backToProducts')}
        </Link>

        <div className="grid gap-8 lg:grid-cols-2">
          <ProductGallery images={product.images} productName={product.name} />

          <div>
            <div className="flex flex-wrap gap-2">
              {product.badge.map((label, index) => (
                <span
                  key={label}
                  className="inline-flex items-center gap-2 rounded-md bg-ink-700 px-3 py-1.5 text-xs font-semibold text-white"
                >
                  {index === 0 && <SignalIcon className="h-3.5 w-3.5" />}
                  {label}
                </span>
              ))}
            </div>

            <h1 className="mt-4 text-2xl font-bold text-brand-600 sm:text-3xl">{product.name}</h1>

            {hasVariants ? (
              // Client component: the price follows the selected variant.
              <ProductVariantPicker
                productId={product.id}
                attributes={product.attributes}
                variants={product.variants}
                chooseLabel={t('choose')}
                unavailableLabel={t('variantUnavailable')}
                addToCartLabel={t('addToCart')}
                addToCartExtra={whatsappButton}
              >
                {details}
              </ProductVariantPicker>
            ) : (
              <>
                <PriceLine price={product.price} originalPrice={product.originalPrice} />
                {details}
                <AddToCart productId={product.id} variantId={null} label={t('addToCart')} extra={whatsappButton} />
              </>
            )}

            <h2 className="mt-5 text-sm font-bold text-gray-900">{t('description')}:</h2>
            <p className="mt-2 leading-relaxed text-gray-600">{product.shortDescription}</p>

            {/* <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                href="/contact"
                className="mt-0 bg-brand-600 rounded-full border-2 border-brand-600 px-8 py-3 text-sm font-bold text-white tracking-wider text-brand-600 uppercase transition hover:bg-brand-600 hover:text-white"
              >
                {t('enquireNow')}
              </Link>
              <a
                href={`tel:${CONTACT_PHONE}`}
                className="mt-0 rounded-full border-2 border-brand-600 px-8 py-3 text-sm font-bold tracking-wider text-brand-600 uppercase transition hover:bg-brand-600 hover:text-white"
              >
                {t('callUsNow')}
              </a>
              
            </div> */}

            {/* {product.highlights.length > 0 && (
              <div className="mt-8 grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2">
                {product.highlights.map((highlight) => (
                  <div key={highlight} className="flex items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-brand-200 text-brand-600">
                      <CheckIcon className="h-5 w-5" />
                    </span>
                    <span className="text-sm text-gray-700">{highlight}</span>
                  </div>
                ))}
              </div>
            )} */}
          </div>
        </div>

        
      </div>
    </div>
    <div className="mx-auto lg:max-w-7xl px-4 py-8 sm:py-10">
    <ProductTabs
          tabs={[
            {
              id: 'benefits',
              label: t('featuresAndBenefits'),
              content: (
                <ProductBenefits benefits={product.benefits} />
              )
            },
            {
              id: 'specifications',
              label: t('specifications'),
              content: product.specifications.length > 0 && (
                <div className="bg-white">
                  {product.specifications.map((section) => (
                    <div
                      key={section.title}
                      className="mb-6 overflow-hidden rounded-xl border border-gray-200 last:mb-0"
                    >
                      <div className="bg-brand-100 px-6 py-3 text-lg font-bold text-gray-900">
                        {section.title}
                      </div>
                      <table className="w-full text-base">
                        <tbody>
                          {section.rows.map((row) => (
                            <tr key={row.label} className="border-t border-gray-200">
                              <td className="w-1/3 whitespace-pre-line bg-brand-50 px-6 py-4 align-top font-semibold text-brand-700">
                                {row.label}
                              </td>
                              <td className="whitespace-pre-line px-6 py-4 align-top leading-relaxed text-gray-700">
                                {row.value}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              )
            },
            {
              id: 'package',
              label: t('packageAndSubscription'),
              content: (
                <ProductPackage
                  featureLabel={t('featureColumn')}
                  detailsLabel={t('detailsColumn')}
                  rows={product.packageDetails}
                />
              )
            },
            {
              id: 'box-contents',
              label: t('whatsInTheBox'),
              content: (
                <>
                  <ProductPackage
                    featureLabel={t('featureColumn')}
                    detailsLabel={t('detailsColumn')}
                    rows={product.boxContents.rows}
                  />
                  {product.boxContents.items.length > 0 && (
                    <div className="mx-auto max-w-md rounded-xl border border-gray-200 bg-white p-8">
                      <h3 className="text-lg font-bold text-gray-900">{t('whatsInTheBox')}?</h3>
                      <ul className="mt-4 space-y-3">
                        {product.boxContents.items.map((item) => (
                          <li key={item} className="flex items-start gap-2 text-sm text-gray-700">
                            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-600" />
                            {item}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </>
              )
            }
          ]}
        />
        </div>

        <FaqSection />
        </div>
  );
}
