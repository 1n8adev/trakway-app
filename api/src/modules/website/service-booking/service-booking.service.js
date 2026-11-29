// Business logic for website service bookings.
const constants = require('../../../constants/serviceBooking');
const env = require('../../../config/env');
const { sendMail } = require('../../../utils/mailer');
const { newServiceBookingAdminEmail } = require('../../../utils/emailTemplates');
const bookingRepository = require('./service-booking.repository');

const FIELDS = ['vehicle_type', 'service', 'preferred_date', 'preferred_time', 'name', 'email',
  'phone', 'address', 'pincode', 'state'];

// Saves a booking request (status "open") and emails the team. Returns what the "Thanks!" screen needs.
async function create(data, ipAddress) {
  const row = {};
  for (const key of FIELDS) row[key] = data[key] ?? null;
  const booking = await bookingRepository.create({ ...row, ip_address: ipAddress });
  notifyTeam(constants.withLabels({ ...row, ...booking, preferred_date: row.preferred_date }));
  return constants.withLabels(booking);
}

// Emails ADMIN_BOOKING_EMAIL in the background; a mail failure never fails the booking.
function notifyTeam(booking) {
  if (!env.adminBookingEmails.length) return;
  sendMail({
    to: env.adminBookingEmails.join(','),
    replyTo: booking.email || undefined,
    ...newServiceBookingAdminEmail({ booking }),
  }).catch((err) => console.error(`Booking ${booking.booking_no} email failed:`, err.message));
}

// Dropdown options for the form, so the website and API use the same lists.
function options() {
  const { VEHICLE_TYPES, SERVICES, TIME_SLOTS, INDIAN_STATES } = constants;
  return { vehicle_types: VEHICLE_TYPES, services: SERVICES, time_slots: TIME_SLOTS, states: INDIAN_STATES };
}

module.exports = { create, options };
