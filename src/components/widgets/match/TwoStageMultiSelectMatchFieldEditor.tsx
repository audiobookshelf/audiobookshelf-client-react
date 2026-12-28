'use client'

import { MultiSelectItem } from '@/components/ui/MultiSelect'
import TwoStageMultiSelect from '@/components/ui/TwoStageMultiSelect'
import { useGlobalToast } from '@/contexts/ToastContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { Series } from '@/types/api'
import { useFormatter } from 'next-intl'
import { memo, useCallback } from 'react'
import { BaseMatchFieldEditor } from './BaseMatchFieldEditor'

interface TwoStageMultiSelectMatchFieldEditorProps {
  usageChecked: boolean
  onUsageChange: (checked: boolean) => void
  selectedItems: MultiSelectItem<{ value: string; modifier: string }>[]
  items: MultiSelectItem<string>[]
  onItemAdded: (item: MultiSelectItem<{ value: string; modifier: string }>) => void
  onItemRemoved: (item: MultiSelectItem<{ value: string; modifier: string }>) => void
  onItemEdited: (item: MultiSelectItem<{ value: string; modifier: string }>, index: number) => void
  disabled?: boolean
  label: string
  currentValue?: Series[]
  onReplaceAll?: (items: Series[]) => void
}

function TwoStageMultiSelectMatchFieldEditor({
  usageChecked,
  onUsageChange,
  selectedItems,
  items,
  onItemAdded,
  onItemRemoved,
  onItemEdited,
  disabled,
  label,
  currentValue,
  onReplaceAll
}: TwoStageMultiSelectMatchFieldEditorProps) {
  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()
  const format = useFormatter()

  const handleUseCurrentValue = useCallback(() => {
    if (currentValue && currentValue.length > 0) {
      if (onReplaceAll) {
        onReplaceAll(currentValue)
      } else {
        // Fallback: add all items
        currentValue.forEach((series) => {
          onItemAdded({
            value: series.id || `new-${Math.floor(Math.random() * 10000)}`,
            content: { value: series.name, modifier: series.sequence || '' }
          })
        })
      }
    }
  }, [currentValue, onReplaceAll, onItemAdded])

  const hasCurrentValue = currentValue !== undefined && currentValue.length > 0

  const formattedValue = currentValue
    ? format.list(
        currentValue.map((s) => (s.sequence ? `${s.name} #${s.sequence}` : s.name)),
        { type: 'unit' }
      )
    : ''

  const currentValueDisplay = hasCurrentValue
    ? t.rich('MessageCurrentlyWithLink', {
        0: formattedValue,
        link: (chunks) => (
          <a title={t('LabelClickToUseCurrentValue')} className="link-underline cursor-pointer" onClick={handleUseCurrentValue}>
            {chunks}
          </a>
        )
      })
    : null

  return (
    <BaseMatchFieldEditor usageChecked={usageChecked} onUsageChange={onUsageChange} currentValueDisplay={currentValueDisplay} hasCurrentValue={hasCurrentValue}>
      <TwoStageMultiSelect
        selectedItems={selectedItems}
        items={items}
        onItemAdded={onItemAdded}
        onItemRemoved={onItemRemoved}
        onItemEdited={onItemEdited}
        onValidate={(content) => (/\s/.test(content.modifier) ? t('MessageSeriesSequenceCannotContainSpaces') : null)}
        onValidationError={(message) => showToast(message, { type: 'error' })}
        disabled={disabled || !usageChecked}
        label={label}
      />
    </BaseMatchFieldEditor>
  )
}

export default memo(TwoStageMultiSelectMatchFieldEditor)
