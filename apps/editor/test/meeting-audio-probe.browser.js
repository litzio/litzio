async (page, { expect }) => {
  await page.context().grantPermissions(["microphone"], { origin: await page.evaluate(() => location.origin) });
  try {
    const mic = await page.evaluate(async () => {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      try {
        return { secure: isSecureContext, tracks: stream.getAudioTracks().length };
      } finally {
        for (const track of stream.getTracks()) track.stop();
      }
    });
    expect(mic).toEqual({ secure: true, tracks: 1 });
    const displayApi = await page.evaluate(() => typeof navigator.mediaDevices.getDisplayMedia);
    expect(displayApi).toBe("function");
    console.log("Loopback HTTP browser probe:", { mic, displayApi });
  } finally {
    await page.context().clearPermissions();
  }
}
