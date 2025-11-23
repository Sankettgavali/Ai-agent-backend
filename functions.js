// functions.js
export async function getSum(args) {
  const {a,b} = args
  return a + b;
}

export async function getTime(args) {
  const {country} = args
  // accepts either string or object { country: 'Asia/Kolkata' }
  const tz = typeof country === "string" ? country : (country?.country || country?.timezone);
  const time = new Date().toLocaleString("en-US", { timeZone: tz });
  return `Current time in ${tz} is ${time}`;
}

// example e-commerce stubs
export async function getOrderStatus(orderId) {
  return { orderId, status: "In Transit", lastSeen: "Warehouse A" };
}

export async function getOrderLocation(orderId) {
  return { orderId, lat: 19.07, lon: 72.87, desc: "Out for delivery" };
}

export async function createRefundTicket(orderId, reason) {
  return { ticketId: "R12345", orderId, status: "opened", reason };
}

export async function contactSupport(userId, msg) {
  return { ok: true, message: "Support will contact you in 24 hours." };
}
