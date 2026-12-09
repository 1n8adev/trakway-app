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

module.exports = { normalizeImei, isValidImei, imeiError, normalizeVehicle, vehicleError };
