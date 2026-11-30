import ReferenceCompiler from '../../general/ReferenceCompiler';
import { anatomyReferenceCompilerConfig } from './referenceCompilerConfig';

export default function AnatomyReferenceCompiler({ currentUser }) {
  return <ReferenceCompiler config={anatomyReferenceCompilerConfig} currentUser={currentUser} />;
}
