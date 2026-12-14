export function createMockPaymentGateway() {
  const refundsByBooking = new Map();

  return {
    async charge(paymentToken) {
      return { status: paymentToken === "tok_declined" ? "declined" : "success" };
    },
    async refund(bookingReference, amountCents) {
      if (
        typeof bookingReference !== "string" ||
        bookingReference.trim() === "" ||
        !Number.isSafeInteger(amountCents) ||
        amountCents < 0
      ) {
        throw new TypeError("A booking reference and whole-cent refund are required");
      }
      const previous = refundsByBooking.get(bookingReference);
      if (previous) {
        if (previous.amountCents !== amountCents) {
          throw new Error("A booking refund cannot be changed after it is recorded");
        }
        return { ...previous, duplicate: true };
      }

      const result = {
        status: "success",
        bookingReference,
        amountCents,
        duplicate: false,
      };
      refundsByBooking.set(bookingReference, result);
      return { ...result };
    },
  };
}
