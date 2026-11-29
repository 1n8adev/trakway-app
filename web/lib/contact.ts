// Business contact details shared across the site.
// TODO: replace with the real business number before launch (used for "Call" links).
export const CONTACT_PHONE = '+919876543210';

// WhatsApp chat number (floating button, product page WhatsApp button).
export const WHATSAPP_PHONE = '+919790919242';

// wa.me link, optionally with a prefilled message.
export function whatsappUrl(message?: string) {
  const base = `https://wa.me/${WHATSAPP_PHONE.replace(/\D/g, '')}`;
  return message ? `${base}?text=${encodeURIComponent(message)}` : base;
}
