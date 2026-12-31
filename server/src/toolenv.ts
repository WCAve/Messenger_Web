/** The environment for helper programs (ffmpeg, heif-dec …): ours, without passwords and keys. They read files other people sent. */
export function toolEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(process.env).filter(([k]) => !/PASSWORD|KEY|TOKEN|SECRET/i.test(k)));
}
