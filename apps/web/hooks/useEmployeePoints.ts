'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateEmployeePointEntry,
  EmployeePointEntryResponse,
  EmployeePointHistoryResponse,
  EmployeePointLeaderboardRow,
} from '@ohmypos/api-contracts';
import { apiFetch } from '@/lib/api';

export const EMPLOYEE_POINTS_QUERY_KEYS = {
  all: ['employee-points'] as const,
  leaderboard: ['employee-points', 'leaderboard'] as const,
  history: (userId: string) => ['employee-points', 'history', userId] as const,
};

export function useEmployeePointLeaderboard() {
  return useQuery({
    queryKey: EMPLOYEE_POINTS_QUERY_KEYS.leaderboard,
    queryFn: () =>
      apiFetch<EmployeePointLeaderboardRow[]>('/employee-points/leaderboard'),
  });
}

/** Newest 100 entries; `meta.total` says when there are more. */
// shortcut: first page only, add paging when a KASIR passes 100 entries (DEBT-090).
export function useEmployeePointHistory(userId: string | null) {
  return useQuery({
    queryKey: EMPLOYEE_POINTS_QUERY_KEYS.history(userId ?? ''),
    queryFn: () =>
      apiFetch<EmployeePointHistoryResponse>(
        `/employee-points?userId=${userId}&limit=100`,
      ),
    enabled: userId !== null,
  });
}

export function useCreateEmployeePointEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: CreateEmployeePointEntry) =>
      apiFetch<EmployeePointEntryResponse>('/employee-points', {
        method: 'POST',
        body: JSON.stringify(data),
      }),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: EMPLOYEE_POINTS_QUERY_KEYS.all,
      }),
  });
}
