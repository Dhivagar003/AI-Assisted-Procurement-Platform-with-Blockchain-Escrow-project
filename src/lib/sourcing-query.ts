import { queryOptions } from '@tanstack/react-query';
import { sourcingWorkspace } from './sourcing-actions';
export const sourcingQuery = queryOptions({ queryKey: ['sourcing'], queryFn: () => sourcingWorkspace(), staleTime: 0, refetchInterval: 30000 });
