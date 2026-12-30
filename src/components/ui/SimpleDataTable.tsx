'use client'

import DataTable, { type DataTableColumn, type DataTableProps } from './DataTable'

export type { DataTableColumn }

export type SimpleDataTableProps<T> = Omit<DataTableProps<T>, 'selection' | 'bulkActions' | 'sorting'>

export default function SimpleDataTable<T>(props: SimpleDataTableProps<T>) {
  return <DataTable {...props} />
}
