export function S3SourceFields() {
  return <>
    <label>Адрес S3<input name="s3Endpoint" type="url" required maxLength={400} placeholder="https://s3.example.org" /></label>
    <div className="input-pair">
      <label>Бакет<input name="s3Bucket" required maxLength={255} /></label>
      <label>Регион<input name="s3Region" required maxLength={100} defaultValue="us-east-1" /></label>
    </div>
    <label>Префикс объектов<input name="s3Prefix" maxLength={1024} placeholder="Например, uploads/" /></label>
    <div className="input-pair">
      <label>Ключ доступа<input name="s3AccessKey" required maxLength={512} autoComplete="off" /></label>
      <label>Секретный ключ<input name="s3SecretKey" type="password" required maxLength={512} autoComplete="new-password" /></label>
    </div>
    <label className="checkbox"><input type="checkbox" name="s3PathStyle" defaultChecked /> Бакет в пути URL (path-style)</label>
    <p className="job-field-note">Ключу нужны права на просмотр списка и чтение объектов выбранного бакета.</p>
  </>;
}
