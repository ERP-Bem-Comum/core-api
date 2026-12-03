export type ContractDocumentError =
  | 'document-invalid-file-name'
  | 'document-empty-mime-type'
  | 'document-negative-size'
  | 'document-invalid-hash-sha256'
  | 'document-invalid-version'
  | 'document-retention-before-upload'
  | 'document-empty-delete-reason'
  | 'document-delete-reason-too-long'
  | 'document-delete-before-upload'
  | 'document-supersede-self'
  | 'document-supersede-before-upload';
