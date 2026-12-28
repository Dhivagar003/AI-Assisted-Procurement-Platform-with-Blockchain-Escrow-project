import { createFileRoute } from "@tanstack/react-router";
import { MyWallet } from "@/components/payment/my-wallet";
export const Route = createFileRoute("/_authenticated/manager/wallet")({ component: MyWallet });
