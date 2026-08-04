import * as fs from 'fs';
import * as path from 'path';
import {
  ExtractedRelation,
  WorkspaceIncrementalCacheData,
  WorkspaceIncrementalCacheEntry
} from '../types';

export class WorkspaceIncrementalCache {
  private readonly cacheFilePath: string;
  private readonly data: WorkspaceIncrementalCacheData;

  constructor(workspaceRoot: string) {
    this.cacheFilePath = path.join(workspaceRoot, 'metrics-data', 'workspace-cache.json');
    this.data = this.load();
  }

  public get(fileId: string): WorkspaceIncrementalCacheEntry | undefined {
    return this.data.entries[fileId];
  }

  public set(
    fileId: string,
    hash: string,
    mtimeMs: number,
    metrics: Record<string, number>,
    relations: ExtractedRelation[]
  ): void {
    this.data.entries[fileId] = {
      hash,
      mtimeMs,
      metrics,
      relations
    };
  }

  public save(): void {
    const dir = path.dirname(this.cacheFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    fs.writeFileSync(this.cacheFilePath, JSON.stringify(this.data, null, 2), 'utf8');
  }

  private load(): WorkspaceIncrementalCacheData {
    if (!fs.existsSync(this.cacheFilePath)) {
      return {
        schemaVersion: 1,
        entries: {}
      };
    }

    try {
      const raw = fs.readFileSync(this.cacheFilePath, 'utf8');
      const parsed = JSON.parse(raw) as WorkspaceIncrementalCacheData;
      if (!parsed || typeof parsed !== 'object' || !parsed.entries) {
        return {
          schemaVersion: 1,
          entries: {}
        };
      }
      return parsed;
    } catch {
      return {
        schemaVersion: 1,
        entries: {}
      };
    }
  }
}
