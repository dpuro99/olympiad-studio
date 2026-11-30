import ReferenceCompiler from '../../general/ReferenceCompiler';
import { rocksAndMineralsReferenceCompilerConfig } from './referenceCompilerConfig';

export default function RocksAndMineralsReferenceCompiler({ currentUser }) {
  return <ReferenceCompiler config={rocksAndMineralsReferenceCompilerConfig} currentUser={currentUser} />;
}
