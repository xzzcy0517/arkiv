import { Injectable } from '@nestjs/common';
import { UploadSession } from '@prisma/client';
import { ossCompleteFailed } from '../common/errors/storage-errors';
import { UploadCompleteResult } from './uploads-complete.types';

/**
 * OSS 上传会话完成合并服务（TODO 4.2–4.6 的实现位置）。
 *
 * 阶段 4.1 仅接入分发骨架：会话必须已由 UploadsService 通过条件更新 ACTIVE → MERGING
 * 并取得进程内合并互斥后调用本服务。当前实现不访问 OSS、不写 files/upload_chunks，
 * 也不触碰本地磁盘；直接抛出明确的 OSS_COMPLETE_FAILED，由调用方统一记录失败并回退 ACTIVE。
 *
 * 后续任务将在此依次实现：
 * - 4.2 ListParts 分片完整性核对与缺片/坏片处理；
 * - 4.3 CompleteMultipartUpload、超时/不确定结果处理与 NoSuchUpload 语义；
 * - 4.4 0 字节 OSS 会话 PutObject + HeadObject 校验；
 * - 4.5 HeadObject 大小/MIME/CRC64 最终对象校验与异常对象清理；
 * - 4.6 完成落库事务、同名去重与幂等返回。
 */
@Injectable()
export class OssCompleteService {
  complete(session: UploadSession): Promise<UploadCompleteResult> {
    return Promise.reject(
      ossCompleteFailed(undefined, {
        message: 'OSS 完成合并功能尚未接入',
        details: {
          reason: 'oss_complete_not_implemented',
          storageType: session.storageType,
        },
      }),
    );
  }
}
