/** 测试公共助手。 */
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** 建一次性临时目录。 */
export async function makeTmpDir(prefix = 'dpr-test-'): Promise<string> {
  return mkdtemp(join(tmpdir(), prefix))
}
