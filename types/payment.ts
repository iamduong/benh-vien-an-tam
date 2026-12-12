export type PaymentEndpointQuery = {
  orderId: string;
  amount: string;
  orderInfo: string;
  signature: string;
  returnUrl?: string;
};

export type ResultEndpoint = {
  isValid: boolean;
  errorMessage: string | null;
  orderUuid: string;
  type: string;
  amount: number;
  content: string;
  payUrl: string;
  returnUrl?: string | null;
};

export type PaymentApiErrorResponse = {
  message?: string;
  errors?: Partial<ResultEndpoint> & {
    errorMessage?: string | null;
  };
};
