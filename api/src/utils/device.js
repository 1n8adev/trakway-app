// IMEI and vehicle-number helpers shared by order devices and the Devices page.

// Strips spaces/dashes so pasted or scanned IMEIs compare equal.
const normalizeImei = (value) => (typeof value === 'string' ? value.replace(/[\s-]/g, '') : value);

// 15 digits whose last digit is the Luhn check digit (catches most typos).
function isValidImei(imei) {
  if (typeof imei !== 'string' || !/^\d{15}$/.test(imei)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i += 1) {
    let digit = Number(imei[i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

const imeiError = (imei) => {
  if (!imei) return 'IMEI is required';
  if (!/^\d{15}$/.test(imei)) return 'IMEI must be exactly 15 digits';
  if (!isValidImei(imei)) return 'Not a valid IMEI (check digit mismatch) — please re-check the number';
  return null;
};

// "tn 09 ab-1234" → "TN09AB1234"
const normalizeVehicle = (value) => (typeof value === 'string' ? value.replace(/[\s.-]/g, '').toUpperCase() : value);

// Indian registration numbers: state series (TN09AB1234, DL1CAB1234) or Bharat series (22BH1234AB).
const VEHICLE_REGEX = /^(?:[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}|\d{2}BH\d{4}[A-Z]{1,2})$/;

const vehicleError = (vehicle) => {
  if (!vehicle) return 'Vehicle number is required';
  if (!VEHICLE_REGEX.test(vehicle)) return 'Enter a valid vehicle number, e.g. TN09AB1234';
  return null;
};

// SIM card number (ICCID, printed on the card): 19–20 digits; spaces/dashes stripped.
const normalizeSim = (value) => (typeof value === 'string' ? value.replace(/[\s-]/g, '') : value);

const simError = (sim) => {
  if (typeof sim !== 'string' || !/^\d+$/.test(sim)) return 'SIM number must contain digits only';
  if (sim.length < 19 || sim.length > 20) return 'SIM number must be 19 or 20 digits';
  return null;
};

// Plan / recharge length in months: 1 month … 5 years.
const MAX_MONTHS = 60;
const monthsError = (value, label = 'Months') => (Number.isInteger(value) && value >= 1 && value <= MAX_MONTHS
  ? null : `${label} must be a whole number from 1 to ${MAX_MONTHS}`);

// Indian mobile number of the SIM: 10 digits (a leading 91 / 0 is dropped).
const normalizeMobile = (value) => {
  if (typeof value !== 'string') return value;
  const digits = value.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
};

module.exports = {
  normalizeImei, isValidImei, imeiError, normalizeVehicle, vehicleError, normalizeSim, simError, normalizeMobile,
  monthsError, MAX_MONTHS,
};
