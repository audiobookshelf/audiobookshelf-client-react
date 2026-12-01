'use client'

import Link from 'next/link'

import AuthorImage from '@/components/covers/AuthorImage'
import IconBtn from '@/components/ui/IconBtn'
import ExpandableHtml from '@/components/widgets/ExpandableHtml'
import ItemSlider from '@/components/widgets/ItemSlider'
import SelectableShelfMediaCard from '@/components/widgets/media-card/SelectableShelfMediaCard'
import { useCardSize } from '@/contexts/CardSizeContext'
import { useLibrary } from '@/contexts/LibraryContext'
import { useSocketEvent } from '@/contexts/SocketContext'
import { useUser } from '@/contexts/UserContext'
import { useTypeSafeTranslations } from '@/hooks/useTypeSafeTranslations'
import { filterEncode } from '@/lib/filterUtils'
import { Author, AuthorsNumBooksUpdatedPayload, BookshelfView } from '@/types/api'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'

import AuthorEditModal from '@/components/modals/AuthorEditModal'

interface AuthorClientProps {
  author: Author
}

export default function AuthorClient({ author: authorProp }: AuthorClientProps) {
  const t = useTypeSafeTranslations()
  const { library, showSubtitles } = useLibrary()
  const { user, userMediaProgress, serverSettings, ereaderDevices } = useUser()
  const { sizeMultiplier } = useCardSize()
  const router = useRouter()

  const [author, setAuthor] = useState<Author>(authorProp)
  const [isEditModalOpen, setIsEditModalOpen] = useState(false)

  // Use local state if available, otherwise fall back to prop
  // This allows immediate UI updates after editing
  const libraryItems = author.libraryItems || []
  const series = author.series || []

  // Sync prop updates to local state
  // This allows the component to reflect new data if the parent (Server Component) re-fetches
  useEffect(() => {
    setAuthor(authorProp)
  }, [authorProp])

  const handleAuthorUpdated = useCallback(
    (updatedAuthor: Author) => {
      if (updatedAuthor.id === author.id) {
        setAuthor((prev) => ({ ...prev, ...updatedAuthor }))
      }
    },
    [author.id]
  )

  const handleAuthorsNumBooksUpdated = useCallback(
    (payload: AuthorsNumBooksUpdatedPayload) => {
      const update = payload.authors.find((a) => a.id === author.id)
      if (update) {
        setAuthor((prev) => ({ ...prev, numBooks: update.numBooks }))
      }
    },
    [author.id]
  )

  const handleAuthorRemoved = useCallback(
    (data: Author | { id: string; libraryId: string }) => {
      const id = 'id' in data ? data.id : (data as Author).id
      if (id === author.id) {
        // Redirect to authors list if current author is deleted
        router.replace(`/library/${library.id}/authors`)
      }
    },
    [author.id, library.id, router]
  )

  useSocketEvent<Author>('author_updated', handleAuthorUpdated)
  useSocketEvent<AuthorsNumBooksUpdatedPayload>('authors_num_books_updated', handleAuthorsNumBooksUpdated)
  useSocketEvent<Author | { id: string; libraryId: string }>('author_removed', handleAuthorRemoved)

  return (
    <div className="w-full" style={{ fontSize: sizeMultiplier + 'rem' }}>
      <div className="gap-8e flex flex-col md:flex-row">
        <div className="w-48e max-w-48e mx-auto">
          <div className="h-60e w-full">
            <AuthorImage author={author} className="h-full w-full" />
          </div>
        </div>
        <div className="flex-1">
          <div className="gap-2e mb-2e flex items-center">
            <h1 className="text-[1.5em]">{author.name}</h1>
            <IconBtn
              borderless
              size="small"
              // todo add this affect to icon btn?
              iconClass="hover:text-warning hover:scale-120 transition-colors transition-transform duration-100"
              onClick={() => setIsEditModalOpen(true)}
            >
              edit
            </IconBtn>
          </div>
          {author.description && <ExpandableHtml html={author.description} lineClamp={7} className="max-w-[48em]" />}
        </div>
      </div>

      {libraryItems.length > 0 && (
        <div className="mt-8e -ms-2e">
          <ItemSlider
            title={
              <Link href={`/library/${library.id}/items?filter=authors.${filterEncode(author.id)}`} className="link-underline transition-colors">
                {t('LabelXBooks', { count: libraryItems.length })}
              </Link>
            }
            bleed={false}
          >
            {libraryItems.map((libraryItem, entityIndex) => {
              const mediaProgress = libraryItem.media?.id ? userMediaProgress.getByMediaItemId(libraryItem.media.id) : undefined
              return (
                <div key={libraryItem.id} className="mx-2e shrink-0">
                  <SelectableShelfMediaCard
                    scopeId="author-books"
                    libraryItem={libraryItem}
                    cardType="book"
                    bookshelfView={BookshelfView.DETAIL}
                    dateFormat={serverSettings?.dateFormat ?? 'MM/dd/yyyy'}
                    timeFormat={serverSettings?.timeFormat ?? 'HH:mm'}
                    userPermissions={user.permissions}
                    ereaderDevices={ereaderDevices}
                    showSubtitles={showSubtitles}
                    mediaProgress={mediaProgress}
                    shelfEntities={libraryItems}
                    entityIndex={entityIndex}
                  />
                </div>
              )
            })}
          </ItemSlider>
        </div>
      )}

      {series.map((bookSeries) => {
        const seriesTitle = (
          <>
            <Link href={`/library/${library.id}/series/${bookSeries.id}`} className="link-underline transition-colors">
              {bookSeries.name}
            </Link>
            <span className="text-foreground-subdued ps-2e">{t('LabelSeries')}</span>
          </>
        )
        return (
          <div key={bookSeries.id} className="-ms-2e shrink-0">
            <ItemSlider title={seriesTitle} bleed={false}>
              {bookSeries.items?.map((libraryItem, entityIndex) => {
                const mediaProgress = libraryItem.media?.id ? userMediaProgress.getByMediaItemId(libraryItem.media.id) : undefined
                const seriesItems = bookSeries.items ?? []
                return (
                  <div key={libraryItem.id} className="mx-2e shrink-0">
                    <SelectableShelfMediaCard
                      scopeId={bookSeries.id}
                      libraryItem={libraryItem}
                      cardType="book"
                      bookshelfView={BookshelfView.DETAIL}
                      dateFormat={serverSettings?.dateFormat ?? 'MM/dd/yyyy'}
                      timeFormat={serverSettings?.timeFormat ?? 'HH:mm'}
                      userPermissions={user.permissions}
                      ereaderDevices={ereaderDevices}
                      showSubtitles={showSubtitles}
                      mediaProgress={mediaProgress}
                      shelfEntities={seriesItems}
                      entityIndex={entityIndex}
                    />
                  </div>
                )
              })}
            </ItemSlider>
          </div>
        )
      })}

      {isEditModalOpen && <AuthorEditModal isOpen={isEditModalOpen} user={user} author={author} onClose={() => setIsEditModalOpen(false)} />}
    </div>
  )
}
