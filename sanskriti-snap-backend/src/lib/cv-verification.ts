import { Types } from "mongoose";

import type { CompareRequest, CvClient } from "./cv-contract";
import { ApiError } from "./errors";

export type CvVerificationArtifact = {
  _id: Types.ObjectId;
  coverImageUrl?: string | null;
};

export type BuildVerificationCompareRequestInput = {
  artifact: CvVerificationArtifact;
  verificationImage: string;
  topK: number;
  hasReferenceEmbedding: boolean;
  cvClient: CvClient;
};

export async function buildVerificationCompareRequest({
  artifact,
  verificationImage,
  topK,
  hasReferenceEmbedding,
  cvClient,
}: BuildVerificationCompareRequestInput): Promise<CompareRequest> {
  if (hasReferenceEmbedding) {
    return {
      image: verificationImage,
      artifactId: artifact._id.toString(),
      topK,
    };
  }

  if (!artifact.coverImageUrl) {
    throw new ApiError(
      "CV_UNAVAILABLE",
      "This artifact has no image to verify against.",
      { retryable: false },
    );
  }

  const coverEmbedding = await cvClient.embed({ image: artifact.coverImageUrl });
  if (
    coverEmbedding.embeddingDimension <= 0 ||
    coverEmbedding.embedding.length !== coverEmbedding.embeddingDimension
  ) {
    throw new ApiError(
      "CV_UNAVAILABLE",
      "The CV service returned an invalid embedding.",
      { retryable: true, retryAfterSeconds: 30 },
    );
  }

  return {
    image: verificationImage,
    references: [
      {
        referenceId: artifact._id.toString(),
        embedding: coverEmbedding.embedding,
        embeddingDimension: coverEmbedding.embeddingDimension,
      },
    ],
    topK,
    model: coverEmbedding.model,
  };
}
