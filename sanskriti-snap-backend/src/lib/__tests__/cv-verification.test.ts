import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CvClient } from "../cv-contract";
import {
  buildVerificationCompareRequest,
  cacheCoverEmbedding,
} from "../cv-verification";
import { ApiError } from "../errors";

const { findOneAndUpdate } = vi.hoisted(() => ({
  findOneAndUpdate: vi.fn(),
}));

vi.mock("@/models/artifact", () => ({
  ArtifactReference: { findOneAndUpdate },
}));

const artifactId = new Types.ObjectId();
const model = { name: "fake", version: "1" };

function clientWithEmbed(embed = vi.fn()) {
  return {
    embed,
    compare: vi.fn(),
  } as unknown as CvClient;
}

describe("buildVerificationCompareRequest", () => {
  beforeEach(() => {
    findOneAndUpdate.mockReset();
  });

  it("uses stored artifact references when one has a usable embedding", async () => {
    const embed = vi.fn();
    const { request, coverEmbedding } = await buildVerificationCompareRequest({
      artifact: { _id: artifactId, coverImageUrl: "https://cdn/cover.jpg" },
      verificationImage: "https://cdn/snap.jpg",
      topK: 3,
      hasReferenceEmbedding: true,
      cvClient: clientWithEmbed(embed),
    });

    expect(request).toEqual({
      image: "https://cdn/snap.jpg",
      artifactId: artifactId.toString(),
      topK: 3,
    });
    expect(coverEmbedding).toBeUndefined();
    expect(embed).not.toHaveBeenCalled();
  });

  it("embeds the cover image and uses it as the reference when no stored embedding exists", async () => {
    const embedding = [0.1, 0.2, 0.3];
    const embed = vi.fn().mockResolvedValue({
      embedding,
      embeddingDimension: embedding.length,
      model,
    });
    const { request, coverEmbedding } = await buildVerificationCompareRequest({
      artifact: { _id: artifactId, coverImageUrl: "https://cdn/cover.jpg" },
      verificationImage: "https://cdn/snap.jpg",
      topK: 3,
      hasReferenceEmbedding: false,
      cvClient: clientWithEmbed(embed),
    });

    expect(embed).toHaveBeenCalledWith({ image: "https://cdn/cover.jpg" });
    expect(request).toEqual({
      image: "https://cdn/snap.jpg",
      references: [
        {
          referenceId: artifactId.toString(),
          embedding,
          embeddingDimension: embedding.length,
        },
      ],
      topK: 3,
      model,
    });
    expect(coverEmbedding).toEqual({
      referenceId: artifactId.toString(),
      embedding,
      embeddingDimension: embedding.length,
      model,
    });
  });

  it("uses an existing cover reference id when provided", async () => {
    const referenceId = new Types.ObjectId();
    const embedding = [0.1, 0.2, 0.3];
    const { request } = await buildVerificationCompareRequest({
      artifact: { _id: artifactId, coverImageUrl: "https://cdn/cover.jpg" },
      verificationImage: "https://cdn/snap.jpg",
      topK: 3,
      hasReferenceEmbedding: false,
      referenceId,
      cvClient: clientWithEmbed(
        vi.fn().mockResolvedValue({
          embedding,
          embeddingDimension: embedding.length,
          model,
        }),
      ),
    });

    expect(request.references).toEqual([
      {
        referenceId: referenceId.toString(),
        embedding,
        embeddingDimension: embedding.length,
      },
    ]);
  });

  it("fails when no stored embedding and no cover image exist", async () => {
    await expect(
      buildVerificationCompareRequest({
        artifact: { _id: artifactId, coverImageUrl: null },
        verificationImage: "https://cdn/snap.jpg",
        topK: 3,
        hasReferenceEmbedding: false,
        cvClient: clientWithEmbed(),
      }),
    ).rejects.toMatchObject({
      code: "CV_UNAVAILABLE",
      status: 503,
    } satisfies Partial<ApiError>);
  });
});

describe("cacheCoverEmbedding", () => {
  it("upserts the generated cover embedding into the artifact dataset", async () => {
    const referenceId = new Types.ObjectId();
    const embedding = [0.1, 0.2, 0.3];

    await cacheCoverEmbedding({
      artifactId,
      coverImageUrl: "https://cdn/cover.jpg",
      coverEmbedding: {
        referenceId: referenceId.toString(),
        embedding,
        embeddingDimension: embedding.length,
        model,
      },
    });

    expect(findOneAndUpdate).toHaveBeenCalledWith(
      { _id: referenceId, artifactId },
      {
        $setOnInsert: {
          imageUrl: "https://cdn/cover.jpg",
          cloudinaryPublicId: null,
          isCover: false,
        },
        $set: {
          embedding,
          embeddingDimension: embedding.length,
          cvModel: model,
        },
      },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true,
      },
    );
  });
});
