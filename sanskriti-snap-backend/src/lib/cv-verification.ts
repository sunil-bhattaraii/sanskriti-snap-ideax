import { Types } from "mongoose";

import type { CompareRequest, CvClient } from "./cv-contract";
import { ApiError } from "./errors";
import { ArtifactReference } from "@/models/artifact";

export type CvVerificationArtifact = {
  _id: Types.ObjectId;
  coverImageUrl?: string | null;
};

export type CoverEmbedding = {
  referenceId: string;
  embedding: number[];
  embeddingDimension: number;
  model?: { name: string; version: string };
};

export type BuildVerificationCompareRequestInput = {
  artifact: CvVerificationArtifact;
  verificationImage: string;
  topK: number;
  hasReferenceEmbedding: boolean;
  referenceId?: Types.ObjectId;
  cvClient: CvClient;
};

export type BuildVerificationCompareRequestResult = {
  request: CompareRequest;
  coverEmbedding?: CoverEmbedding;
};

export async function buildVerificationCompareRequest({
  artifact,
  verificationImage,
  topK,
  hasReferenceEmbedding,
  referenceId,
  cvClient,
}: BuildVerificationCompareRequestInput): Promise<BuildVerificationCompareRequestResult> {
  if (hasReferenceEmbedding) {
    return {
      request: {
        image: verificationImage,
        artifactId: artifact._id.toString(),
        topK,
      },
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

  const generatedReferenceId =
    referenceId?.toString() ?? artifact._id.toString();

  return {
    request: {
      image: verificationImage,
      references: [
        {
          referenceId: generatedReferenceId,
          embedding: coverEmbedding.embedding,
          embeddingDimension: coverEmbedding.embeddingDimension,
        },
      ],
      topK,
      model: coverEmbedding.model,
    },
    coverEmbedding: {
      referenceId: generatedReferenceId,
      embedding: coverEmbedding.embedding,
      embeddingDimension: coverEmbedding.embeddingDimension,
      model: coverEmbedding.model,
    },
  };
}

export async function cacheCoverEmbedding({
  artifactId,
  coverImageUrl,
  coverEmbedding,
}: {
  artifactId: Types.ObjectId;
  coverImageUrl: string;
  coverEmbedding: CoverEmbedding;
}) {
  await ArtifactReference.findOneAndUpdate(
    {
      _id: new Types.ObjectId(coverEmbedding.referenceId),
      artifactId,
    },
    {
      $setOnInsert: {
        imageUrl: coverImageUrl,
        cloudinaryPublicId: null,
        isCover: false,
      },
      $set: {
        embedding: coverEmbedding.embedding,
        embeddingDimension: coverEmbedding.embeddingDimension,
        cvModel: coverEmbedding.model,
      },
    },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
    },
  );
}
