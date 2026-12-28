import { queryOptions } from '@tanstack/react-query';
import { portalData } from './portal-actions';
import { listConversations } from './business-actions';
import { deliveryData } from './delivery-actions';

export const portalQuery = queryOptions({ queryKey: ['portal'], queryFn: () => portalData(), staleTime: 0 });
export const conversationsQuery = queryOptions({ queryKey: ['conversations'], queryFn: () => listConversations(), staleTime: 0 });
export const deliveryQuery = queryOptions({ queryKey: ['delivery'], queryFn: () => deliveryData(), staleTime: 0 });
