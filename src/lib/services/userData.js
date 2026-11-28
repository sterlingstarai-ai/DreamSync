import useAuthStore from '../../store/useAuthStore';

export function getActiveUserRows(rows, userId = useAuthStore.getState().user?.id) {
  if (!userId) return [];
  return rows.filter(row => row.userId === userId && !row.deletedAt);
}
