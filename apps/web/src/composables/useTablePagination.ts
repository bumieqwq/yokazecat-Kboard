import { computed, ref, type ComputedRef } from "vue";
import type { PaginationProps } from "naive-ui";

export function useTablePagination(
  defaultPageSize = 15,
  pageSizes: number[] = [10, 15, 20, 50],
): ComputedRef<PaginationProps> {
  const page = ref(1);
  const pageSize = ref(defaultPageSize);
  return computed<PaginationProps>(() => ({
    page: page.value,
    pageSize: pageSize.value,
    pageSizes,
    showSizePicker: true,
    prefix: ({ itemCount }) => `共 ${itemCount ?? 0} 条`,
    onChange(nextPage: number) {
      page.value = nextPage;
    },
    onUpdatePageSize(nextSize: number) {
      pageSize.value = nextSize;
      page.value = 1;
    },
  }));
}

export function createStaticPagination(
  defaultPageSize = 10,
  pageSizes: number[] = [10, 20, 50],
): PaginationProps {
  return {
    pageSize: defaultPageSize,
    pageSizes,
    showSizePicker: true,
    prefix: ({ itemCount }) => `共 ${itemCount ?? 0} 条`,
  };
}
