import SkeletonBar from '@/components/ui/SkeletonBar'

export default function ItemLoading() {
  return (
    <div className="w-full" aria-busy="true">
      <div className="relative isolate h-full min-h-[calc(100vh-var(--header-height))]">
        <div className="relative z-1 p-6 sm:p-8">
          <div className="mx-auto w-full max-w-6xl">
            <div className="flex flex-col gap-6 md:flex-row md:gap-8">
              <div className="mx-auto flex w-full max-w-72 shrink-0 items-start justify-center md:w-52 md:max-w-52 md:justify-start">
                <SkeletonBar className="aspect-square w-full rounded-sm" />
              </div>

              <div className="flex-1">
                <SkeletonBar className="h-8 w-3/4 max-w-md" />
                <SkeletonBar className="mt-2 h-5 w-1/2 max-w-xs" />

                <div className="mt-6 flex flex-col gap-2">
                  <SkeletonBar className="h-4 w-56" />
                  <SkeletonBar className="h-4 w-44" />
                  <SkeletonBar className="h-4 w-36" />
                  <SkeletonBar className="h-4 w-32" />
                </div>

                <div className="flex items-center gap-2 pt-4">
                  <SkeletonBar className="h-9 w-24 rounded-md" />
                  <SkeletonBar className="h-9 w-9 rounded-md" />
                  <SkeletonBar className="h-9 w-9 rounded-md" />
                </div>

                <div className="mt-6 flex flex-col gap-2">
                  <SkeletonBar className="h-4 w-full" />
                  <SkeletonBar className="h-4 w-11/12" />
                  <SkeletonBar className="h-4 w-2/3" />
                </div>

                <div className="mt-8 flex flex-col gap-3">
                  <SkeletonBar className="h-6 w-36" />
                  <SkeletonBar className="h-24 w-full rounded-sm" />
                  <SkeletonBar className="h-24 w-full rounded-sm" />
                  <SkeletonBar className="h-24 w-full rounded-sm" />
                  <SkeletonBar className="h-24 w-full rounded-sm" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
