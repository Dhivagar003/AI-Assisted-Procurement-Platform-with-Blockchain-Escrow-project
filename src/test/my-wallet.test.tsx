import {it,expect,vi} from "vitest";
import {render,screen,cleanup} from "@testing-library/react";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {MyWallet} from "@/components/payment/my-wallet";
const api=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/api/payment.functions",()=>({walletAccountFn:api}));
vi.mock("@/lib/local/auth",()=>({getUser:()=>({role:"manager",id:"owner"})}));
vi.mock("@/lib/i18n",()=>({useT:()=>({t:(key:string)=>key})}));
it("shows an account without a selected invoice and never presents a disabled chain as a zero balance",async()=>{
 for(const enabled of [true,false]){
  api.mockResolvedValueOnce(enabled?{address:"0xabc",role:"manager",balance:10000000,paid:0,held:0,refunded:0,entries:[]}:null);
  const client=new QueryClient();
  render(<QueryClientProvider client={client}><MyWallet/></QueryClientProvider>);
  expect(await screen.findByText(enabled?"wa.empty":"wa.off")).toBeInTheDocument();
  expect(!!screen.queryByText("0xabc")).toBe(enabled);
  cleanup();client.clear();
 }
});
