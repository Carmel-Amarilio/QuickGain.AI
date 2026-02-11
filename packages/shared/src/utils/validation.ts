export function isMarketHours(date: Date = new Date()): boolean {
  const day = date.getDay();
  // 0 = Sunday, 6 = Saturday
  if (day === 0 || day === 6) {
    return false;
  }

  // Convert to ET time (simplified - should use proper timezone library)
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const time = hours * 60 + minutes;

  // Market hours: 9:30 AM - 4:00 PM ET
  const marketOpen = 9 * 60 + 30; // 9:30 AM
  const marketClose = 16 * 60; // 4:00 PM

  return time >= marketOpen && time < marketClose;
}

export function validateSymbol(symbol: string): boolean {
  // Basic validation: 1-5 uppercase letters
  return /^[A-Z]{1,5}$/.test(symbol);
}

export function validatePrice(price: number): boolean {
  return price > 0 && Number.isFinite(price);
}

export function validateQuantity(quantity: number): boolean {
  return quantity > 0 && Number.isInteger(quantity);
}
