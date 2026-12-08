export function createMockPaymentGateway() {
  return {
    async charge(paymentToken) {
      return { status: paymentToken === "tok_declined" ? "declined" : "success" };
    },
  };
}
