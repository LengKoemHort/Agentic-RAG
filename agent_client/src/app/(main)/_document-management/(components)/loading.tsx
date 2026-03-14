import React from "react";

interface LoadingProps {
  isVectorProcessed?: boolean;
  indexingStage?: string;
  indexingMessage?: string | null;
}

const DEACTIVATING_STAGE = "deactivating_previous_versions";

export default function Loading({
  isVectorProcessed,
  indexingStage,
  indexingMessage,
}: LoadingProps) {
  // const [loading, setLoading] = useState(true);
  // useEffect(() => {
  //   const timer = setTimeout(() => setLoading(false), 20200);
  //   return () => clearTimeout(timer);
  // }, []);

  // if (!loading) return null;

  if (isVectorProcessed)
    return (
      <div className="flex flex-col items-center justify-center">
        <div className="badge badge-soft badge-success h-5 px-1.5 text-[10px]">
          <div
            className="tooltip"
            data-tip={indexingMessage || "Document is ready to ask question"}
          >
            <button className="">Ready</button>
          </div>
        </div>
      </div>
    );

  const label = indexingStage === DEACTIVATING_STAGE ? "Updating Index" : "Processing";
  const tooltip =
    indexingMessage ||
    (indexingStage === DEACTIVATING_STAGE
      ? "Deactivating previous version vectors before indexing the new version."
      : "Document is processing in the server.");
  const badgeClass =
    indexingStage === DEACTIVATING_STAGE
      ? "badge-soft badge-warning"
      : "badge-soft badge-error";

  return (
    <div className="flex flex-col items-center justify-center">
      <div className="flex flex-col items-center">
        <div className={`badge h-5 px-1.5 text-[10px] ${badgeClass}`}>
          <div className="tooltip" data-tip={tooltip}>
            <button className="">{label}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
