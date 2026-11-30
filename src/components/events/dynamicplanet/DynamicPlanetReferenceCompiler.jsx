import ReferenceCompiler from '../../general/ReferenceCompiler';
import { dynamicPlanetReferenceCompilerConfig } from './referenceCompilerConfig';

export default function DynamicPlanetReferenceCompiler({ currentUser }) {
  return <ReferenceCompiler config={dynamicPlanetReferenceCompilerConfig} currentUser={currentUser} />;
}
