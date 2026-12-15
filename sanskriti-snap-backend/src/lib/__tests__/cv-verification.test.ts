import { Types } from "mongoose";
import { describe, expect, it, vi } from "vitest";

import type { CvClient } from "../cv-contract";
import { buildVerificationCompareRequest } from "../cv-verification";
import { ApiError } from "../errors";

const artifactId = new Types.ObjectId();
const model = { name: "fake", version: "1" };

function clientWithEmbed(embed = vi.fn()) {
  return {
    embed,
    compare: vi.fn(),
  } as unknown as CvClient;
}

describe("buildVerificationCompareRequest", () => {
  it("uses stored artifact references when one has a usable embedding", async () => {
    const embed = vi.fn();
    const req = await buildVerificationCompareRequest({
      artifact: { _id: artifactId, coverImageUrl: "https://cdn/cover.jpg" },
      verificationImage: "https://cdn/snap.jpg",
      topK: 3,
      hasReferenceEmbedding: true,
      cvClient: clientWithEmbed(embed),
    });

    expect(req).toEqual({
      image: "https://cdn/snap.jpg",
      artifactId: artifactId.toString(),
      topK: 3,
    });
    expect(embed).not.toHaveBeenCalled();
  });

  it("embeds the cover image and uses it as the reference when no stored embedding exists", async () => {
    const embedding = [0.1, 0.2, 0.3];
    const embed = vi.fn().mockResolvedValue({
      embedding,
      embeddingDimension: embedding.length,
      model,
    });
    const req = await buildVerificationCompareRequest({
      artifact: { _id: artifactId, coverImageUrl: "https://cdn/cover.jpg" },
      verificationImage: "https://cdn/snap.jpg",
      topK: 3,
      hasReferenceEmbedding: false,
      cvClient: clientWithEmbed(embed),
    });

    expect(embed).toHaveBeenCalledWith({ image: "https://cdn/cover.jpg" });
    expect(req).toEqual({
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
