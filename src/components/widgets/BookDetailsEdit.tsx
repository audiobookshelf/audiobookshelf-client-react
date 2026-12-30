'use client'

import { useGlobalToast } from '@/contexts/ToastContext'
import { DetailsEditRef, UpdatePayload, useDetailsEdit } from '@/hooks/useDetailsEdit'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { Author, BookLibraryItem, BookMetadata, Series } from '@/types/api'
import React, { useCallback, useMemo } from 'react'
import Checkbox from '../ui/Checkbox'
import MultiSelect, { MultiSelectItem } from '../ui/MultiSelect'
import SlateEditor from '../ui/SlateEditor'
import TextInput from '../ui/TextInput'
import TwoStageMultiSelect from '../ui/TwoStageMultiSelect'

type Details = Omit<BookMetadata, 'titleIgnorePrefix' | 'descriptionPlain' | 'publishedDate' | 'series'> & {
  /** Edit forms always work with the expanded `Series[]` shape. */
  series: Series[]
}

const BOOK_TEXT_TRIM_FIELDS: (keyof Details)[] = ['title', 'subtitle', 'isbn', 'asin', 'publisher', 'language']

export type BookDetailsEditRef = DetailsEditRef<Details>
export type BookUpdatePayload = UpdatePayload<Details>

interface BookDetailsEditProps {
  libraryItem: BookLibraryItem
  availableAuthors: MultiSelectItem<string>[]
  availableNarrators: MultiSelectItem<string>[]
  availableGenres: MultiSelectItem<string>[]
  availableTags: MultiSelectItem<string>[]
  availableSeries: MultiSelectItem<string>[]
  onChange?: (details: { libraryItemId: string; hasChanges: boolean }) => void
  onSubmit?: (details: { updatePayload: UpdatePayload<Details>; hasChanges: boolean }) => void
  ref?: React.Ref<BookDetailsEditRef>
}

const BookDetailsEdit = ({
  libraryItem,
  availableAuthors = [],
  availableNarrators = [],
  availableGenres = [],
  availableTags = [],
  availableSeries = [],
  onChange,
  onSubmit,
  ref
}: BookDetailsEditProps) => {
  const t = useTypeSafeTranslations()
  const { showToast } = useGlobalToast()

  const media = useMemo(() => libraryItem.media || {}, [libraryItem.media])

  const editMetadata = useMemo((): Details => {
    const meta = media.metadata as BookMetadata
    const year = String(meta?.publishedYear ?? '').trim()
    return {
      ...meta,
      publishedYear: /^\d+$/.test(year) ? year : undefined,
      authors: Array.isArray(meta?.authors) ? meta.authors.map((a) => ({ id: a.id, name: a.name })) : [],
      series: Array.isArray(meta?.series) ? meta.series.map((s) => ({ id: s.id, name: s.name, sequence: s.sequence || '' })) : []
    }
  }, [media.metadata])

  const editTags = useMemo(() => [...(media.tags || [])], [media.tags])

  const batchAppendLogic = useCallback(
    (state: { details: Details }, detailsToUpdate: Partial<Details>) => ({
      ...state.details,
      genres: detailsToUpdate.genres ? [...new Set([...(state.details.genres || []), ...detailsToUpdate.genres])] : state.details.genres,
      narrators: detailsToUpdate.narrators ? [...new Set([...(state.details.narrators || []), ...detailsToUpdate.narrators])] : state.details.narrators,
      authors: detailsToUpdate.authors
        ? [...state.details.authors, ...detailsToUpdate.authors.filter((newItem) => !state.details.authors.find((p) => p.id === newItem.id))]
        : state.details.authors,
      series: detailsToUpdate.series
        ? [...state.details.series, ...detailsToUpdate.series.filter((newItem) => !state.details.series.find((p) => p.id === newItem.id))]
        : state.details.series
    }),
    []
  )

  const extractAuthor = useCallback((details: Details) => {
    return (details.authors || []).map((au) => au.name).join(', ')
  }, [])

  const {
    details,
    tags,
    updateField: handleFieldUpdate,
    updateTags,
    submitForm,
    initialDetails,
    dirtyFields
  } = useDetailsEdit<Details>({
    metadata: editMetadata,
    tags: editTags,
    libraryItemId: libraryItem.id,
    ref,
    extractAuthor,
    onChange,
    onSubmit,
    batchAppendLogic,
    trimFields: BOOK_TEXT_TRIM_FIELDS
  })

  const authorItems = useMemo(() => details.authors.map((a) => ({ value: a.id, content: a.name })), [details.authors])
  const handleAddAuthor = useCallback(
    (item: MultiSelectItem<string>) => {
      const newAuthor: Author = { id: item.value, name: item.content }
      handleFieldUpdate('authors')([...details.authors, newAuthor])
    },
    [details.authors, handleFieldUpdate]
  )
  const handleRemoveAuthor = useCallback(
    (item: MultiSelectItem<string>) => {
      handleFieldUpdate('authors')(details.authors.filter((a) => a.id !== item.value))
    },
    [details.authors, handleFieldUpdate]
  )

  type SeriesSelectItem = {
    value: string
    content: {
      value: string
      modifier: string
    }
  }

  const seriesItems = useMemo(
    () =>
      details.series.map((s) => ({
        value: s.id,
        content: { value: s.name, modifier: s.sequence || '' }
      })),
    [details.series]
  )
  const handleAddSeries = useCallback(
    (item: SeriesSelectItem) => {
      const newSeries: Series = {
        id: item.value,
        name: item.content.value,
        sequence: item.content.modifier
      }
      handleFieldUpdate('series')([...details.series, newSeries])
    },
    [details.series, handleFieldUpdate]
  )
  const handleRemoveSeries = useCallback(
    (item: SeriesSelectItem) => {
      handleFieldUpdate('series')(details.series.filter((s) => s.id !== item.value))
    },
    [details.series, handleFieldUpdate]
  )
  const handleEditSeries = useCallback(
    (item: SeriesSelectItem, index: number) => {
      const editedSeries: Series = {
        id: item.value,
        name: item.content.value,
        sequence: item.content.modifier
      }
      const newSeriesList = [...details.series]
      newSeriesList[index] = editedSeries
      handleFieldUpdate('series')(newSeriesList)
    },
    [details.series, handleFieldUpdate]
  )

  const genreItems = useMemo(() => (details.genres || []).map((g) => ({ value: g, content: g })), [details.genres])
  const handleAddGenre = useCallback(
    (item: MultiSelectItem<string>) => {
      handleFieldUpdate('genres')([...(details.genres || []), item.content])
    },
    [details.genres, handleFieldUpdate]
  )
  const handleRemoveGenre = useCallback(
    (item: MultiSelectItem<string>) => {
      handleFieldUpdate('genres')((details.genres || []).filter((g) => g !== item.value))
    },
    [details.genres, handleFieldUpdate]
  )

  const tagItems = useMemo(() => tags.map((t) => ({ value: t, content: t })), [tags])
  const handleAddTag = useCallback(
    (item: MultiSelectItem<string>) => {
      updateTags([...tags, item.content])
    },
    [tags, updateTags]
  )
  const handleRemoveTag = useCallback(
    (item: MultiSelectItem<string>) => {
      updateTags(tags.filter((t) => t !== item.value))
    },
    [tags, updateTags]
  )

  const narratorItems = useMemo(() => (details.narrators || []).map((n) => ({ value: n, content: n })), [details.narrators])
  const handleAddNarrator = useCallback(
    (item: MultiSelectItem<string>) => {
      handleFieldUpdate('narrators')([...(details.narrators || []), item.content])
    },
    [details.narrators, handleFieldUpdate]
  )
  const handleRemoveNarrator = useCallback(
    (item: MultiSelectItem<string>) => {
      handleFieldUpdate('narrators')((details.narrators || []).filter((n) => n !== item.value))
    },
    [details.narrators, handleFieldUpdate]
  )

  return (
    <div className="relative h-full w-full">
      <form
        className="h-full w-full px-2 py-6 md:px-4"
        onSubmit={(e) => {
          e.preventDefault()
          submitForm()
        }}
      >
        <div className="-mx-1 flex flex-wrap">
          <div className="w-full px-1 md:w-1/2">
            <TextInput
              value={details.title || ''}
              onChange={handleFieldUpdate('title')}
              label={t('LabelTitle')}
              dirty={dirtyFields.has('title')}
              trimWhitespace
            />
          </div>
          <div className="mt-2 grow px-1 md:mt-0">
            <TextInput
              value={details.subtitle || ''}
              onChange={handleFieldUpdate('subtitle')}
              label={t('LabelSubtitle')}
              dirty={dirtyFields.has('subtitle')}
              trimWhitespace
            />
          </div>
        </div>

        <div className="-mx-1 mt-2 flex flex-wrap">
          <div className="w-full px-1 md:w-3/4">
            <MultiSelect
              selectedItems={authorItems}
              onItemAdded={handleAddAuthor}
              onItemRemoved={handleRemoveAuthor}
              label={t('LabelAuthors')}
              items={availableAuthors}
              dirty={dirtyFields.has('authors')}
              allowNew
            />
          </div>
          <div className="mt-2 grow px-1 md:mt-0 md:w-28">
            <TextInput
              value={details.publishedYear || ''}
              onChange={handleFieldUpdate('publishedYear')}
              type="number"
              label={t('LabelPublishYear')}
              dirty={dirtyFields.has('publishedYear')}
            />
          </div>
        </div>

        <div className="-mx-1 mt-2 flex">
          <div className="grow px-1">
            <TwoStageMultiSelect
              label={t('LabelSeries')}
              items={availableSeries.map((item) => ({ value: item.value, content: item.content as string }))}
              selectedItems={seriesItems}
              onItemAdded={handleAddSeries}
              onItemRemoved={handleRemoveSeries}
              onItemEdited={handleEditSeries}
              onValidate={(content) => (/\s/.test(content.modifier) ? t('MessageSeriesSequenceCannotContainSpaces') : null)}
              onValidationError={(message) => showToast(message, { type: 'error' })}
              dirty={dirtyFields.has('series')}
            />
          </div>
        </div>

        <SlateEditor
          srcContent={initialDetails.description || ''}
          onUpdate={handleFieldUpdate('description')}
          label={t('LabelDescription')}
          dirty={dirtyFields.has('description')}
          className="mt-2"
        />

        <div className="-mx-1 mt-2 flex flex-wrap">
          <div className="w-full px-1 md:w-1/2">
            <MultiSelect
              selectedItems={genreItems}
              onItemAdded={handleAddGenre}
              onItemRemoved={handleRemoveGenre}
              label={t('LabelGenres')}
              items={availableGenres}
              dirty={dirtyFields.has('genres')}
              allowNew
            />
          </div>
          <div className="mt-2 grow px-1 md:mt-0">
            <MultiSelect
              selectedItems={tagItems}
              onItemAdded={handleAddTag}
              onItemRemoved={handleRemoveTag}
              label={t('LabelTags')}
              items={availableTags}
              dirty={dirtyFields.has('tags')}
              allowNew
            />
          </div>
        </div>

        <div className="-mx-1 mt-2 flex flex-wrap">
          <div className="w-full px-1 md:w-1/2">
            <MultiSelect
              selectedItems={narratorItems}
              onItemAdded={handleAddNarrator}
              onItemRemoved={handleRemoveNarrator}
              label={t('LabelNarrators')}
              items={availableNarrators}
              dirty={dirtyFields.has('narrators')}
              allowNew
            />
          </div>
          <div className="mt-2 w-1/2 px-1 md:mt-0 md:w-1/4">
            <TextInput
              value={details.isbn || ''}
              onChange={handleFieldUpdate('isbn')}
              label="ISBN" // i18n-ignore
              dirty={dirtyFields.has('isbn')}
              trimWhitespace
            />
          </div>
          <div className="mt-2 w-1/2 px-1 md:mt-0 md:w-1/4">
            <TextInput
              value={details.asin || ''}
              onChange={handleFieldUpdate('asin')}
              label="ASIN" // i18n-ignore
              dirty={dirtyFields.has('asin')}
              trimWhitespace
            />
          </div>
        </div>

        <div className="-mx-1 mt-2 flex flex-wrap">
          <div className="w-full px-1 md:w-1/4">
            <TextInput
              value={details.publisher || ''}
              onChange={handleFieldUpdate('publisher')}
              label={t('LabelPublisher')}
              dirty={dirtyFields.has('publisher')}
              trimWhitespace
            />
          </div>
          <div className="mt-2 w-1/2 px-1 md:mt-0 md:w-1/4">
            <TextInput
              value={details.language || ''}
              onChange={handleFieldUpdate('language')}
              label={t('LabelLanguage')}
              dirty={dirtyFields.has('language')}
              trimWhitespace
            />
          </div>
          <div className="mt-2 flex w-full items-center gap-6 px-1 md:contents">
            <div className="flex h-10 flex-1 items-center md:mt-6 md:w-1/4 md:flex-none md:px-1">
              <Checkbox
                value={details.explicit}
                onChange={handleFieldUpdate('explicit')}
                label={t('LabelExplicit')}
                dirty={dirtyFields.has('explicit')}
                labelClass="ps-2 text-base font-semibold"
              />
            </div>
            <div className="flex h-10 flex-1 items-center md:mt-6 md:w-1/4 md:flex-none md:px-1">
              <Checkbox
                value={details.abridged}
                onChange={handleFieldUpdate('abridged')}
                label={t('LabelAbridged')}
                dirty={dirtyFields.has('abridged')}
                labelClass="ps-2 text-base font-semibold"
              />
            </div>
          </div>
        </div>
      </form>
    </div>
  )
}

export default BookDetailsEdit
