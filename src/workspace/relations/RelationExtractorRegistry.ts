import { PythonRelationExtractor } from './PythonRelationExtractor';

export class RelationExtractorRegistry {
  private readonly pythonExtractor = new PythonRelationExtractor();

  public getPythonExtractor(): PythonRelationExtractor {
    return this.pythonExtractor;
  }
}
