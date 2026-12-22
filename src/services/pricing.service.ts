import { SeminarEvent } from "../entity/common/seminar-event";

export type PriceQuote = {
  currency: string;
  pricingTier: "standard" | "group";
  unitPrice: number;
  unitMinor: number;
  amountMinor: number;
  total: number;
};

const MINOR_UNITS = 100;

export const quotePrice = (event: SeminarEvent, participants: number): PriceQuote => {
  const isGroup = participants >= event.groupMinSize;
  const unitPrice = Number(isGroup ? event.groupPrice : event.price);
  const unitMinor = Math.round(unitPrice * MINOR_UNITS);
  const amountMinor = unitMinor * participants;

  return {
    currency: event.currency,
    pricingTier: isGroup ? "group" : "standard",
    unitPrice: unitMinor / MINOR_UNITS,
    unitMinor,
    amountMinor,
    total: amountMinor / MINOR_UNITS,
  };
};

export const formatMoney = (amountMinor: number, currency: string): string =>
  new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency }).format(
    amountMinor / MINOR_UNITS,
  );
