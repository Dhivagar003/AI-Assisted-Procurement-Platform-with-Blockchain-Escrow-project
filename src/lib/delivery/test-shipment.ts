export type Shipment = {
  items: string;
  vendor: string;
  recipient: string;
  pickup: string;
  destination: string;
  fee: number;
};
export type RiderJob = Shipment & {
  proofReady?: boolean;
  approved?: boolean;
  trackingId?: string;
  ticket: string;
  reference: string;
  stage: "offered" | "accepted" | "transit";
  expires: number;
};
export type JobChange = {
  ticket: string;
  action: "accept" | "reject" | "pickup" | "position";
  code?: string | undefined;
  latitude?: number | undefined;
  longitude?: number | undefined;
};

type Point = { latitude: number; longitude: number };
export type Trip = {
  trackingId?: string;
  approved?: boolean;
  qr?: string;
  otp?: string;
  pickupPhoto?: string;
  deliveryVerified?: boolean;
  ticket: string;
  invoice: string;
  stage: string;
  archived: boolean;
  items: string;
  vendor: string;
  rider: string;
  events: { stage: string; at: number; hash: string }[];
  total: number | null;
  fee: number;
  paid: boolean;
  recipient: string;
  vendorNet: number | null;
  rating: number;
  feedback: string;
  photo: string;
  digest: string;
  position: (Point & { at: number }) | null;
  origin: Point | null;
  drop: Point | null;
  km: number | null;
  eta: number | null;
  expires: number;
};
export type TripCommand = {
  ticket?: string | undefined;
  action?: "cancel" | "reassign" | "rate" | "proof" | "approve" | undefined;
  scan?: string | undefined;
  quantityOK?: boolean | undefined;
  conditionOK?: boolean | undefined;
  rating?: number | undefined;
  note?: string | undefined;
  photo?: string | undefined;
};
